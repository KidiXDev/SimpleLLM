import { fetch } from '@tauri-apps/plugin-http'

const MAX_FETCH_BYTES = 5 * 1024 * 1024

export class HttpError extends Error {
  readonly status: number
  readonly retryAfterMs: number | undefined

  constructor(message: string, status: number, retryAfterMs?: number) {
    super(message)
    this.status = status
    this.retryAfterMs = retryAfterMs
  }
}

export async function expectOk(name: string, res: Response) {
  if (res.ok) return
  const seconds = Number(res.headers.get('Retry-After'))
  throw new HttpError(
    `${name} ${res.status}: ${await res.text()}`,
    res.status,
    seconds > 0 ? seconds * 1000 : undefined,
  )
}

export async function fetchText(address: string, init: RequestInit) {
  const url = new URL(address)
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error('Only http and https URLs are supported')
  }
  const response = await fetch(url, init)
  const size = Number(response.headers.get('content-length') ?? 0)
  if (size > MAX_FETCH_BYTES) throw new Error('Response is larger than 5 MB')
  return { response, body: await response.text() }
}

export function htmlToText(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  for (const el of doc.querySelectorAll('script, style, noscript, svg, iframe, nav, footer')) {
    el.remove()
  }
  const main = doc.querySelector('main, article') ?? doc.body
  const title = doc.title ? `# ${doc.title}\n\n` : ''
  const text = (main?.textContent ?? '')
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n')
  return title + text
}
