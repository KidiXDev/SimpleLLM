import { fetch } from '@tauri-apps/plugin-http'

import type { SearchResult } from './firecrawl'
import { fetchText, htmlToText } from './web'

export const SEARXNG_PORT = 18888
export const SEARXNG_URL = `http://127.0.0.1:${SEARXNG_PORT}`
const PAGE_TIMEOUT = 8000

interface SearxngResult {
  url: string
  title?: string
  content?: string
}

/** The text of a page, or null when it cannot be read, so its snippet is still used. */
async function readPage(url: string, signal: AbortSignal): Promise<string | null> {
  try {
    const { response, body } = await fetchText(url, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(PAGE_TIMEOUT)]),
    })
    if (!response.ok) return null
    const type = response.headers.get('content-type') ?? ''
    if (type.includes('html')) return htmlToText(body)
    return type.startsWith('text/') ? body : null
  } catch {
    return null
  }
}

export async function searchSearxng(
  query: string,
  signal: AbortSignal,
  limit = 5,
): Promise<SearchResult[]> {
  const params = new URLSearchParams({ q: query, format: 'json' })
  const res = await fetch(`${SEARXNG_URL}/search?${params}`, { signal }).catch((e: unknown) => {
    signal.throwIfAborted()
    throw new Error('SearXNG is not running. Start it in Settings.', { cause: e })
  })
  if (!res.ok) throw new Error(`SearXNG ${res.status}: ${await res.text()}`)
  const { results = [] } = (await res.json()) as { results?: SearxngResult[] }
  const found = await Promise.all(
    results.slice(0, limit).map(async ({ url, title, content }) => {
      const markdown = await readPage(url, signal)
      return { url, title: title || url, description: content ?? '', ...(markdown && { markdown }) }
    }),
  )
  signal.throwIfAborted()
  return found
}
