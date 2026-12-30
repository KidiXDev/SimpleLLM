import { fetch } from '@tauri-apps/plugin-http'
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { toast } from 'vue-sonner'

import type * as Keyless from './keyless'

vi.mock('@tauri-apps/plugin-http', () => ({ fetch: vi.fn() }))

const HOSTS = {
  firecrawl: 'api.firecrawl.dev',
  exa: 'mcp.exa.ai',
  parallel: 'mcp.parallel.ai',
  keenable: 'api.keenable.ai',
}
type Name = keyof typeof HOSTS

const EXA_TEXT =
  'Title: One\nURL: https://exa.test/1\nPublished: N/A\nHighlights:\nTitle: not a result\n\n---\n\nTitle: Two\nURL: https://exa.test/2\nHighlights:\nText'
const mcp = (result: object) => JSON.stringify({ jsonrpc: '2.0', id: 1, result })
const json = (body: string) => new Response(body)

const ANSWERS: Record<Name, () => Response> = {
  firecrawl: () => json('{"data":{"web":[{"url":"https://firecrawl.test"}]}}'),
  exa: () =>
    json(
      `event: message\ndata:\n\ndata: ${mcp({ content: [{ type: 'text', text: EXA_TEXT }] })}\n`,
    ),
  parallel: () =>
    json(
      mcp({
        structuredContent: {
          results: [{ url: 'https://parallel.test', title: null, excerpts: ['a', 'b'] }],
        },
      }),
    ),
  keenable: () => json('{"results":[{"url":"https://keenable.test","title":"K","snippet":"s"}]}'),
}
const limited = (retryAfter?: string) => () =>
  new Response('slow down', {
    status: 429,
    ...(retryAfter && { headers: { 'Retry-After': retryAfter } }),
  })
const offline = () => {
  throw new Error('offline')
}

let calls: Name[] = []

function answerWith(changes: Partial<Record<Name, () => Response>> = {}) {
  calls = []
  const answers = { ...ANSWERS, ...changes }
  vi.mocked(fetch).mockImplementation(async (input) => {
    const { host } = new URL(input instanceof Request ? input.url : input)
    const name = (Object.keys(HOSTS) as Name[]).find((n) => HOSTS[n] === host)
    if (!name) throw new Error(`Unexpected host: ${host}`)
    calls.push(name)
    return answers[name]()
  })
}

describe('keyless search', () => {
  let keyless: typeof Keyless
  const run = () => keyless.searchKeyless('q', new AbortController().signal)

  beforeEach(async () => {
    vi.useRealTimers()
    vi.resetModules()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    keyless = await import('./keyless')
  })

  it('takes turns and reads the answer of every provider', async () => {
    answerWith()
    expect((await run()).map((r) => r.url)).toEqual(['https://firecrawl.test'])
    expect(await run()).toEqual([
      {
        url: 'https://exa.test/1',
        title: 'One',
        description: '',
        markdown: 'Published: N/A\nHighlights:\nTitle: not a result',
      },
      { url: 'https://exa.test/2', title: 'Two', description: '', markdown: 'Highlights:\nText' },
    ])
    expect(await run()).toMatchObject([{ title: 'https://parallel.test', markdown: 'a\n\nb' }])
    expect(await run()).toMatchObject([{ title: 'K', markdown: 's' }])
    await run()
    expect(calls).toEqual(['firecrawl', 'exa', 'parallel', 'keenable', 'firecrawl'])
  })

  it('sends no key to Firecrawl', async () => {
    answerWith()
    await run()
    expect(vi.mocked(fetch).mock.lastCall?.[1]?.headers).not.toHaveProperty('Authorization')
  })

  it('moves on from a limited provider and leaves it out until its limit ends', async () => {
    vi.useFakeTimers()
    answerWith({ firecrawl: limited('120') })
    expect((await run())[0]?.url).toBe('https://exa.test/1')
    expect(keyless.activePause('Firecrawl')?.reason).toBe('limited')
    for (let i = 0; i < 4; i++) await run()
    expect(calls.filter((c) => c === 'firecrawl')).toHaveLength(1)
    vi.advanceTimersByTime(121_000)
    expect(keyless.activePause('Firecrawl')).toBeUndefined()
  })

  it('reads a limit from a tool error, and a refusal from its status', async () => {
    answerWith({
      firecrawl: () => new Response('VPN', { status: 403 }),
      exa: () =>
        json(mcp({ isError: true, content: [{ text: "You've hit Exa's free MCP rate limit." }] })),
    })
    expect((await run())[0]?.url).toBe('https://parallel.test')
    expect(keyless.activePause('Firecrawl')?.reason).toBe('refused')
    expect(keyless.activePause('Exa')?.reason).toBe('limited')
  })

  it('tries again after a failure that passes', async () => {
    let failures = 1
    answerWith({
      firecrawl: () => (failures-- > 0 ? offline() : ANSWERS.firecrawl()),
      exa: offline,
      parallel: offline,
      keenable: offline,
    })
    expect((await run())[0]?.url).toBe('https://firecrawl.test')
    expect(calls).toHaveLength(5)
  })

  it('says why nothing was found, and stops when cancelled', async () => {
    const notify = vi.spyOn(toast, 'error')
    answerWith({ firecrawl: offline, exa: offline, parallel: offline, keenable: offline })
    await expect(run()).rejects.toThrow('not reachable')
    answerWith({ firecrawl: limited(), exa: limited(), parallel: limited(), keenable: limited() })
    await expect(run()).rejects.toThrow('limits are reached')
    expect(calls).toHaveLength(4)
    expect(notify).toHaveBeenCalledTimes(2)

    keyless.pauses['Firecrawl'] = { reason: 'limited', until: 0 }
    const controller = new AbortController()
    answerWith({
      firecrawl: () => {
        controller.abort()
        return offline()
      },
    })
    await expect(keyless.searchKeyless('q', controller.signal)).rejects.toThrow('abort')
    expect(calls).toEqual(['firecrawl'])
  })
})
