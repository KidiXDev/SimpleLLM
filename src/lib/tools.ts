import { safeFileName } from './files'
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

export const CREATE_FILE = 'create_file'

export const createFileTool: ToolDef = {
  type: 'function',
  function: {
    name: CREATE_FILE,
    description:
      'Attach a text file to the reply. The user sees it as a card they can open and download. Use it when the user asks for a file, or for a complete document, page, script or data set such as JSON or CSV. Keep short snippets and explanations in the reply. Write the whole content, without placeholders. To change a file, create it again with the same name and the full new content. Afterwards say in a sentence or two what it contains, and do not repeat the content.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'File name with extension, such as data.json' },
        content: { type: 'string', description: 'The whole content of the file' },
      },
      required: ['name', 'content'],
    },
  },
}

export interface CreatedFile {
  name: string
  content: string
}

export function parseCreatedFile(args: string): CreatedFile | null {
  try {
    const { name, content } = JSON.parse(args) as { name?: unknown; content?: unknown }
    if (typeof name !== 'string' || !name.trim() || content === undefined) return null
    return {
      name: safeFileName(name),
      content: typeof content === 'string' ? content : JSON.stringify(content, null, 2),
    }
  } catch {
    return null
  }
}

export const pendingFileName = (args: string) =>
  /^\s*\{\s*"name"\s*:\s*"((?:[^"\\]|\\.)+)"/.exec(args)?.[1]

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
  if (name === CREATE_FILE) {
    const file = parseCreatedFile(args)
    return JSON.stringify(
      file ? { created: file.name } : { error: 'Pass valid JSON with name and content' },
    )
  }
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
