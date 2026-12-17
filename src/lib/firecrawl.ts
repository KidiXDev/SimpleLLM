import { fetch } from '@tauri-apps/plugin-http'

export interface SearchResult {
  url: string
  title: string
  description: string
  markdown?: string
}

export async function search(
  baseUrl: string,
  apiKey: string,
  query: string,
  signal: AbortSignal,
  limit = 5,
): Promise<SearchResult[]> {
  const res = await fetch(`${baseUrl.replace(/\/+$/, '')}/v2/search`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({ query, limit, scrapeOptions: { formats: ['markdown'] } }),
    signal,
  })
  if (!res.ok) throw new Error(`Firecrawl ${res.status}: ${await res.text()}`)
  const json = (await res.json()) as { data?: { web?: Partial<SearchResult>[] } }
  return (json.data?.web ?? []).map((r) => ({
    url: r.url ?? '',
    title: r.title ?? r.url ?? '',
    description: r.description ?? '',
    ...(r.markdown ? { markdown: r.markdown } : {}),
  }))
}
