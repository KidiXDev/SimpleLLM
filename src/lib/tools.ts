import { search, type SearchResult } from './firecrawl'
import { searchKeyless } from './keyless'
import type { ToolDef } from './openai'
import { searchSearxng } from './searxng'

export const WEB_SEARCH = 'web_search'
const MAX_PAGE_CHARS = 4000

export const webSearchTool: ToolDef = {
  type: 'function',
  function: {
    name: WEB_SEARCH,
    description:
      'Search the web for current information. Returns the top results with page content in markdown. Cite sources by URL.',
    parameters: {
      type: 'object',
      properties: { query: { type: 'string', description: 'Search query' } },
      required: ['query'],
    },
  },
}

export type WebSearchConfig =
  | { provider: 'firecrawl'; baseUrl: string; apiKey: string }
  | { provider: 'keyless' | 'searxng' }

export function searchWeb(config: WebSearchConfig, query: string, signal: AbortSignal) {
  if (config.provider === 'firecrawl') {
    return search(config.baseUrl, config.apiKey, query, signal)
  }
  return config.provider === 'keyless' ? searchKeyless(query, signal) : searchSearxng(query, signal)
}

export async function runTool(
  name: string,
  args: string,
  config: WebSearchConfig | null,
  signal: AbortSignal,
): Promise<string> {
  if (name !== WEB_SEARCH) return JSON.stringify({ error: `Unknown tool: ${name}` })
  if (!config) return JSON.stringify({ error: 'Web search is not configured' })
  const { query } = JSON.parse(args || '{}') as { query?: string }
  if (!query) return JSON.stringify({ error: 'Missing query' })
  const results = await searchWeb(config, query, signal)
  return JSON.stringify(
    results.map((r) => ({ ...r, markdown: r.markdown?.slice(0, MAX_PAGE_CHARS) })),
  )
}

export function parseSources(result: string | undefined): SearchResult[] {
  if (!result) return []
  try {
    const parsed = JSON.parse(result) as unknown
    return Array.isArray(parsed) ? (parsed as SearchResult[]) : []
  } catch {
    return []
  }
}
