import { fetch } from '@tauri-apps/plugin-http'
import { describe, expect, it, vi } from 'vite-plus/test'

import { installCommand, parseStatus } from '@/composables/useSearxng'

import { searchSearxng } from './searxng'

vi.mock('@tauri-apps/plugin-http', () => ({ fetch: vi.fn() }))

const respond = (body: string, type: string) =>
  new Response(body, { headers: { 'content-type': type } })

describe('SearXNG', () => {
  it('adds page text to results and keeps the snippet of a page that fails', async () => {
    vi.mocked(fetch).mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : input.toString()
      if (url.includes('/search?')) {
        const results = [
          { url: 'https://a.test/', title: 'A', content: 'About A' },
          { url: 'https://b.test/', title: '', content: 'About B' },
          { url: 'https://c.test/', title: 'C', content: 'About C' },
        ]
        return respond(JSON.stringify({ results }), 'application/json')
      }
      if (url.startsWith('https://a.test')) return respond('Page A', 'text/plain')
      if (url.startsWith('https://c.test')) return respond('%PDF', 'application/pdf')
      throw new Error('offline')
    })
    expect(await searchSearxng('a&b', new AbortController().signal)).toEqual([
      { url: 'https://a.test/', title: 'A', description: 'About A', markdown: 'Page A' },
      { url: 'https://b.test/', title: 'https://b.test/', description: 'About B' },
      { url: 'https://c.test/', title: 'C', description: 'About C' },
    ])
    expect(vi.mocked(fetch).mock.calls[0]?.[0]).toContain('q=a%26b&format=json')
  })

  it('says when SearXNG is not running, and passes a cancelled search on', async () => {
    vi.mocked(fetch).mockRejectedValue(new Error('connection refused'))
    await expect(searchSearxng('a', new AbortController().signal)).rejects.toThrow('not running')
    await expect(searchSearxng('a', AbortSignal.abort())).rejects.toThrow('abort')
  })

  it('listens on this computer only', () => {
    expect(installCommand('s')).toContain('-p 127.0.0.1:18888:8080')
  })

  it('reads the container state', () => {
    expect(parseStatus('')).toBe('missing')
    expect(parseStatus('running\r\n')).toBe('running')
    expect(parseStatus('exited\n')).toBe('stopped')
  })
})
