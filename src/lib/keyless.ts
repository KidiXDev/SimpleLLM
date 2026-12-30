import { fetch } from '@tauri-apps/plugin-http'
import { reactive } from 'vue'
import { toast } from 'vue-sonner'

import { search as searchFirecrawl, type SearchResult } from './firecrawl'
import { expectOk, HttpError } from './web'

const RESULTS = 5
const ROUNDS = 2
const ATTEMPT_TIMEOUT = 20_000
const LIMITED_PAUSE = 10 * 60_000
const REFUSED_PAUSE = 60 * 60_000
const REFUSED = new Set([401, 402, 403])

interface KeylessProvider {
  name: string
  search: (query: string, signal: AbortSignal) => Promise<SearchResult[]>
}

export interface Pause {
  reason: 'limited' | 'refused'
  until: number
}

interface McpReply {
  result?: {
    isError?: boolean
    content?: { text?: string }[]
    structuredContent?: unknown
  }
  error?: { message: string }
}

const toResult = (url: string, title: string | null | undefined, markdown: string) => ({
  url,
  title: title || url,
  description: '',
  ...(markdown && { markdown }),
})

function parseJsonOrEventStream(body: string): McpReply {
  const messages = body.trimStart().startsWith('{')
    ? [body]
    : body
        .split('\n')
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice('data:'.length).trim())
        .filter(Boolean)
  return (
    messages.map((m) => JSON.parse(m) as McpReply).find((m) => m.result ?? m.error) ?? {
      error: { message: 'Empty answer' },
    }
  )
}

async function callTool(
  server: { name: string; url: string },
  tool: string,
  args: object,
  signal: AbortSignal,
) {
  const res = await fetch(server.url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: tool, arguments: args },
    }),
    signal,
  })
  await expectOk(server.name, res)
  const { result, error } = parseJsonOrEventStream(await res.text())
  const text = result?.content?.map((c) => c.text ?? '').join('\n') ?? ''
  if (error || result?.isError) {
    const message = `${server.name}: ${error?.message ?? text}`
    throw /rate.?limit/i.test(message) ? new HttpError(message, 429) : new Error(message)
  }
  return { text, data: result?.structuredContent }
}

const EXA_RESULT = /(?=^Title: .*\nURL: )/m
const EXA_FIELDS = /^Title: (.*)\nURL: (\S+)\n([\s\S]*)$/

export function parseExa(text: string): SearchResult[] {
  return text.split(EXA_RESULT).flatMap((block) => {
    const [, title, url, body = ''] = EXA_FIELDS.exec(block) ?? []
    return url ? [toResult(url, title, body.replace(/\n+---\s*$/, '').trim())] : []
  })
}

async function searchExa(query: string, signal: AbortSignal) {
  const server = { name: 'Exa', url: 'https://mcp.exa.ai/mcp' }
  const { text } = await callTool(server, 'web_search_exa', { query, numResults: RESULTS }, signal)
  return parseExa(text)
}

async function searchParallel(query: string, signal: AbortSignal) {
  const server = { name: 'Parallel', url: 'https://mcp.parallel.ai/mcp' }
  const args = { objective: query, search_queries: [query] }
  const { text, data } = await callTool(server, 'web_search', args, signal)
  const { results } = (data ?? JSON.parse(text)) as {
    results: { url: string; title?: string | null; excerpts: string[] }[]
  }
  return results.map((r) => toResult(r.url, r.title, r.excerpts.join('\n\n')))
}

async function searchKeenable(query: string, signal: AbortSignal) {
  const res = await fetch('https://api.keenable.ai/v1/search/public', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Keenable-Title': 'SimpleLLM' },
    body: JSON.stringify({ query, max_results: RESULTS }),
    signal,
  })
  await expectOk('Keenable', res)
  const { results } = (await res.json()) as {
    results: { url: string; title?: string; snippet?: string }[]
  }
  return results.map((r) => toResult(r.url, r.title, r.snippet ?? ''))
}

export const KEYLESS_PROVIDERS: readonly KeylessProvider[] = [
  {
    name: 'Firecrawl',
    search: (query, signal) =>
      searchFirecrawl('https://api.firecrawl.dev', null, query, signal, RESULTS),
  },
  { name: 'Exa', search: searchExa },
  { name: 'Parallel', search: searchParallel },
  { name: 'Keenable', search: searchKeenable },
]

export const pauses = reactive<Record<string, Pause>>({})

export function activePause(name: string, now = Date.now()): Pause | undefined {
  const pause = pauses[name]
  return pause && pause.until > now ? pause : undefined
}

export const clockTime = (time: number) =>
  new Date(time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

function pauseAfter(name: string, e: unknown) {
  if (!(e instanceof HttpError)) return
  if (e.status === 429) {
    pauses[name] = { reason: 'limited', until: Date.now() + (e.retryAfterMs ?? LIMITED_PAUSE) }
  } else if (REFUSED.has(e.status)) {
    pauses[name] = { reason: 'refused', until: Date.now() + REFUSED_PAUSE }
  }
}

function unavailable(): string {
  const waits = KEYLESS_PROVIDERS.map(({ name }) => activePause(name)?.until)
  const paused = waits.filter((until) => until !== undefined)
  return paused.length === waits.length
    ? `Free search limits are reached. Try again after ${clockTime(Math.min(...paused))}.`
    : 'Free search is not reachable. Check your connection.'
}

let turn = 0

export async function searchKeyless(query: string, signal: AbortSignal): Promise<SearchResult[]> {
  const first = turn++ % KEYLESS_PROVIDERS.length
  const order = [...KEYLESS_PROVIDERS.slice(first), ...KEYLESS_PROVIDERS.slice(0, first)]
  let failure: unknown
  for (let round = 0; round < ROUNDS; round++) {
    let answered = false
    for (const { name, search } of order) {
      if (activePause(name)) continue
      try {
        const found = await search(
          query,
          AbortSignal.any([signal, AbortSignal.timeout(ATTEMPT_TIMEOUT)]),
        )
        if (found.length) return found.slice(0, RESULTS)
        answered = true
      } catch (e) {
        signal.throwIfAborted()
        console.warn(`${name} search failed`, e)
        failure = e
        pauseAfter(name, e)
      }
    }
    if (answered) return []
  }
  const message = unavailable()
  toast.error(message, { id: 'keyless' })
  throw new Error(message, { cause: failure })
}
