import type { FileList, ToolContext, ToolSpec } from '@plugins/sdk'
import { Channel, invoke } from '@tauri-apps/api/core'
import { fetch } from '@tauri-apps/plugin-http'

import { runTool, WEB_SEARCH, type WebSearchConfig } from '@/lib/tools'

import { isSensitive, replaceText } from './edit'
import type { PermissionRequest } from './policy'
import { analyzeCommand, isOutside } from './shell'

export interface HostToolContext extends ToolContext {
  callId: string
  /** Paths read in this run, with the mtime they had, so writes can detect outside edits. */
  reads: Map<string, number>
  timeout: number
  search: WebSearchConfig | null
}

export interface HostToolSpec extends ToolSpec<HostToolContext> {
  /** Permission requests for one call; tools without it are judged by their effect. */
  requests?(args: Record<string, unknown>, root: string): PermissionRequest[]
}

interface FileText {
  path: string
  content: string
  mtime: number
}

interface Stamp {
  path: string
  mtime: number
}

interface GrepResult {
  matches: { path: string; line: number; text: string }[]
  truncated: boolean
}

interface Exit {
  code: number | null
  timedOut: boolean
}

const DEFAULT_READ_LINES = 2000
const MAX_LIST_DEPTH = 6
const MAX_LINE_CHARS = 2000
const MAX_COMMAND_OUTPUT = 30_000
const TRUNCATED = '\n[Truncated. Narrow the search.]'
const MAX_FETCH_BYTES = 5 * 1024 * 1024
const SENSITIVE = 'Sensitive file'

const str = (v: unknown) => (typeof v === 'string' ? v : '')
const int = (v: unknown, fallback: number) => (Number.isInteger(v) ? (v as number) : fallback)

/** Matches the Rust side's normalization for the common relative forms. */
export function normPath(root: string, path: string): string {
  let p = path.replace(/\\/g, '/').replace(/\/+/g, '/')
  const base = root.replace(/\\/g, '/').replace(/\/+$/, '')
  if (p === base) return '.'
  if (p.startsWith(`${base}/`)) p = p.slice(base.length + 1)
  return p.replace(/^(\.\/)+/, '').replace(/\/$/, '') || '.'
}

export const readText = (root: string, path: string) => invoke<FileText>('ws_read', { root, path })

export const writeText = (root: string, path: string, content: string, expectedMtime: number) =>
  invoke<Stamp>('ws_write', { root, path, content, expectedMtime })

export const listFiles = (root: string, path: string, depth: number) =>
  invoke<FileList>('ws_list', { root, path, depth: Math.min(depth, MAX_LIST_DEPTH) })

export const globFiles = (root: string, pattern: string) =>
  invoke<FileList>('ws_glob', { root, pattern })

/** Matches in secrets such as .env files are left out. */
export async function grepFiles(root: string, pattern: string, glob: string): Promise<GrepResult> {
  const found = await invoke<GrepResult>('ws_grep', { root, pattern, glob: glob || null })
  return { ...found, matches: found.matches.filter((m) => !isSensitive(m.path)) }
}

interface CommandRequest {
  id: string
  root: string
  command: string
  timeout: number
  signal: AbortSignal
  onOutput?: (chunk: string) => void
}

/** Runs a shell command and stops it when `signal` aborts. */
export async function runCommand({ signal, onOutput, ...request }: CommandRequest) {
  let output = ''
  const channel = new Channel<string>((chunk) => {
    output += chunk
    onOutput?.(chunk)
  })
  const kill = () => void invoke('proc_kill', { id: request.id })
  signal.throwIfAborted()
  signal.addEventListener('abort', kill, { once: true })
  try {
    const exit = await invoke<Exit>('proc_run', { ...request, onOutput: channel })
    signal.throwIfAborted()
    return { ...exit, output }
  } finally {
    signal.removeEventListener('abort', kill)
  }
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

export function numbered(content: string, offset: number, limit: number): string {
  const lines = content.split('\n')
  if (lines.at(-1) === '') lines.pop()
  const start = Math.max(1, offset)
  const slice = lines.slice(start - 1, start - 1 + limit)
  const body = slice
    .map(
      (line, i) =>
        `${start + i}\t${line.length > MAX_LINE_CHARS ? `${line.slice(0, MAX_LINE_CHARS)}…` : line}`,
    )
    .join('\n')
  const end = start + slice.length - 1
  const partial = start > 1 || end < lines.length
  return partial ? `${body}\n[Lines ${start}-${end} of ${lines.length}]` : body || '[Empty file]'
}

function fileRequests(kind: 'read' | 'edit', path: string, root: string): PermissionRequest[] {
  const requests: PermissionRequest[] = [kind === 'edit' ? { kind, rule: 'edit' } : { kind }]
  if (isSensitive(path)) requests.push({ kind: 'sensitive', reason: SENSITIVE })
  if (isOutside(path, root)) requests.push({ kind: 'outside', reason: 'Outside the folder' })
  return requests
}

const editRequests = (args: Record<string, unknown>, root: string) =>
  fileRequests('edit', str(args['path']), root)

function htmlToText(html: string): string {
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

export const HOST_TOOLS: HostToolSpec[] = [
  {
    name: 'list_dir',
    description: 'List files and folders. Respects .gitignore. Folders end with /.',
    effect: 'read',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Folder relative to the root. Default "."' },
        depth: { type: 'integer', description: 'How many levels to list. Default 2' },
      },
    },
    async run(args, tc) {
      const listing = await listFiles(tc.root, str(args['path']) || '.', int(args['depth'], 2))
      if (!listing.entries.length) return '[Empty folder]'
      return listing.entries.join('\n') + (listing.truncated ? TRUNCATED : '')
    },
  },
  {
    name: 'read_file',
    description: 'Read a text file. Lines are prefixed with their number and a tab.',
    effect: 'read',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string' },
        offset: { type: 'integer', description: 'First line, from 1' },
        limit: { type: 'integer', description: `Number of lines. Default ${DEFAULT_READ_LINES}` },
      },
      required: ['path'],
    },
    requests: (args, root) => fileRequests('read', str(args['path']), root),
    async run(args, tc) {
      const file = await readText(tc.root, str(args['path']))
      tc.reads.set(file.path, file.mtime)
      return numbered(file.content, int(args['offset'], 1), int(args['limit'], DEFAULT_READ_LINES))
    },
  },
  {
    name: 'glob',
    description: 'Find files by glob pattern, such as "src/**/*.ts". Respects .gitignore.',
    effect: 'read',
    parameters: {
      type: 'object',
      properties: { pattern: { type: 'string' } },
      required: ['pattern'],
    },
    async run(args, tc) {
      const listing = await globFiles(tc.root, str(args['pattern']))
      if (!listing.entries.length) return '[No files]'
      return listing.entries.join('\n') + (listing.truncated ? TRUNCATED : '')
    },
  },
  {
    name: 'grep',
    description: 'Search file contents with a regular expression. Returns path:line: text.',
    effect: 'read',
    parameters: {
      type: 'object',
      properties: {
        pattern: { type: 'string', description: 'Rust regex syntax' },
        glob: { type: 'string', description: 'Only search files matching this glob' },
      },
      required: ['pattern'],
    },
    async run(args, tc) {
      const found = await grepFiles(tc.root, str(args['pattern']), str(args['glob']))
      if (!found.matches.length) return '[No matches]'
      const lines = found.matches.map((m) => `${m.path}:${m.line}: ${m.text}`)
      return lines.join('\n') + (found.truncated ? TRUNCATED : '')
    },
  },
  {
    name: 'write_file',
    description:
      'Create a file, or replace a whole file you have read in this run. Prefer edit_file for changes.',
    effect: 'write',
    parameters: {
      type: 'object',
      properties: { path: { type: 'string' }, content: { type: 'string' } },
      required: ['path', 'content'],
    },
    requests: editRequests,
    async run(args, tc) {
      const path = normPath(tc.root, str(args['path']))
      const stamp = await writeText(tc.root, path, str(args['content']), tc.reads.get(path) ?? 0)
      tc.reads.set(stamp.path, stamp.mtime)
      return `Wrote ${stamp.path}`
    },
  },
  {
    name: 'edit_file',
    description:
      'Replace old_string with new_string in a file you have read in this run. old_string must match one place unless replace_all is set; small whitespace differences are tolerated. Do not include line-number prefixes. Make several edits to one file with several calls.',
    effect: 'write',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string' },
        old_string: { type: 'string' },
        new_string: { type: 'string' },
        replace_all: { type: 'boolean', description: 'Replace every match' },
      },
      required: ['path', 'old_string', 'new_string'],
    },
    requests: editRequests,
    async run(args, tc) {
      const path = normPath(tc.root, str(args['path']))
      const seen = tc.reads.get(path)
      if (seen === undefined) throw new Error(`Read ${path} before editing it`)
      const file = await readText(tc.root, path)
      if (file.mtime !== seen) throw new Error(`${path} changed since it was read. Read it again.`)
      const edit = replaceText(
        file.content,
        str(args['old_string']),
        str(args['new_string']),
        args['replace_all'] === true,
      )
      const stamp = await writeText(tc.root, path, edit.content, file.mtime)
      tc.reads.set(stamp.path, stamp.mtime)
      const count = edit.count > 1 ? ` (${edit.count} places)` : ''
      return `Edited ${stamp.path}${count}${edit.fuzzy ? '. Matched ignoring whitespace.' : ''}`
    },
  },
  {
    name: 'run_command',
    description:
      'Run a shell command in the root folder and return its output and exit code. It cannot read input; use non-interactive flags. Background processes are stopped when it ends.',
    effect: 'exec',
    parameters: {
      type: 'object',
      properties: {
        command: { type: 'string' },
        timeout: { type: 'integer', description: 'Seconds' },
      },
      required: ['command'],
    },
    requests(args, root) {
      const cmd = analyzeCommand(str(args['command']), root)
      if (cmd.safe && !cmd.outside.length) return [{ kind: 'read' }]
      const requests: PermissionRequest[] = cmd.rules.map((rule) => ({
        kind: 'bash',
        rule: rule && `bash:${rule}`,
      }))
      if (cmd.risky) requests.push({ kind: 'risky', reason: 'Risky command' })
      if (cmd.outside.length) {
        requests.push({ kind: 'outside', reason: `Outside the folder: ${cmd.outside.join(', ')}` })
      }
      return requests
    },
    async run(args, tc) {
      const { output, code, timedOut } = await runCommand({
        id: tc.callId,
        root: tc.root,
        command: str(args['command']),
        timeout: Math.min(int(args['timeout'], tc.timeout), tc.timeout),
        signal: tc.signal,
        onOutput: (chunk) => tc.output(chunk),
      })
      const tail =
        output.length > MAX_COMMAND_OUTPUT
          ? `[Showing the last ${MAX_COMMAND_OUTPUT} characters]\n${output.slice(-MAX_COMMAND_OUTPUT)}`
          : output
      const status = timedOut ? 'Timed out' : `Exit code ${code ?? 'unknown'}`
      return `${tail}${tail && !tail.endsWith('\n') ? '\n' : ''}[${status}]`
    },
  },
  {
    name: WEB_SEARCH,
    description:
      'Search the web for current information. Returns the top results with page content in markdown.',
    effect: 'network',
    parameters: {
      type: 'object',
      properties: { query: { type: 'string' } },
      required: ['query'],
    },
    requests: () => [],
    run: (args, tc) => runTool(WEB_SEARCH, JSON.stringify(args), tc.search, tc.signal),
  },
  {
    name: 'web_fetch',
    description:
      'Fetch a web page or file over HTTP(S) and return its text, for example documentation.',
    effect: 'network',
    parameters: {
      type: 'object',
      properties: { url: { type: 'string', description: 'A full http:// or https:// URL' } },
      required: ['url'],
    },
    requests(args) {
      let host = ''
      try {
        host = new URL(str(args['url'])).host
      } catch {
        // invalid URLs fail in run()
      }
      return [{ kind: 'web', rule: host && `web:${host}`, reason: host && `Fetch from ${host}` }]
    },
    async run(args, tc) {
      const { response, body } = await fetchText(str(args['url']), { signal: tc.signal })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const type = response.headers.get('content-type') ?? ''
      return type.includes('html') ? htmlToText(body) : body
    },
  },
]
