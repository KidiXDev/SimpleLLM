import type { FileList, ToolContext, ToolSpec } from '@plugins/sdk'
import { Channel, invoke } from '@tauri-apps/api/core'
import { fetch } from '@tauri-apps/plugin-http'

import { runTool, WEB_SEARCH, type WebSearchConfig } from '@/lib/tools'

import { isSensitive, replaceText } from './edit'
import type { Workspace } from './folders'
import type { PermissionRequest } from './policy'
import { analyzeCommand, isOutside } from './shell'
import type { Skill } from './skills'

export interface HostToolContext extends ToolContext {
  callId: string
  workspace: Workspace
  skills: readonly Skill[]
  /** Paths read in this run, with the mtime they had, so writes can detect outside edits. */
  reads: Map<string, number>
  timeout: number
  search: WebSearchConfig | null
}

export interface HostToolSpec extends ToolSpec<HostToolContext> {
  /** Permission requests for one call; tools without it are judged by their effect. */
  requests?(args: Record<string, unknown>, workspace: Workspace): PermissionRequest[]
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

export const READ_SKILL = 'read_skill'
export const READ_FILE = 'read_file'
export const LIST_DIR = 'list_dir'

const DEFAULT_READ_LINES = 2000
const MAX_LIST_DEPTH = 6
const MAX_LINE_CHARS = 2000
const MAX_COMMAND_OUTPUT = 30_000
const TRUNCATED = '\n[Truncated. Narrow the search.]'
const MAX_FETCH_BYTES = 5 * 1024 * 1024
const SENSITIVE = 'Sensitive file'

const str = (v: unknown) => (typeof v === 'string' ? v : '')
const int = (v: unknown, fallback: number) => (Number.isInteger(v) ? (v as number) : fallback)

export const readText = (root: string, path: string) => invoke<FileText>('ws_read', { root, path })

export const writeText = (root: string, path: string, content: string, expectedMtime: number) =>
  invoke<Stamp>('ws_write', { root, path, content, expectedMtime })

export const listFiles = (root: string, path: string, depth: number) =>
  invoke<FileList>('ws_list', { root, path, depth: Math.min(depth, MAX_LIST_DEPTH) })

/** Files and folders whose path contains `query`, best matches first. */
export async function findPaths(workspace: Workspace, query: string): Promise<string[]> {
  const named = workspace.folders.find((f) => query.startsWith(`${f.name}/`))
  const only = workspace.folders.length > 1 ? named : undefined
  const lists = await Promise.all(
    (only ? [only] : workspace.folders).map(async (folder) => {
      const found = await invoke<string[]>('ws_find', {
        root: folder.path,
        query: only ? query.slice(folder.name.length + 1) : query,
      })
      return found.map((path) => workspace.show(folder, path))
    }),
  )
  return lists.flat()
}

const IMAGE_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
}

/** The image at a path of the workspace, or null when the path is not an image. */
export async function readImage(workspace: Workspace, given: string): Promise<File | null> {
  const type = IMAGE_TYPES[given.split('.').at(-1)?.toLowerCase() ?? '']
  if (!type) return null
  const { folder, path } = workspace.locate(given)
  const bytes = await invoke<ArrayBuffer>('ws_bytes', { root: folder.path, path })
  return new File([bytes], given, { type })
}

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

function fileRequests(
  kind: 'read' | 'edit',
  given: string,
  workspace: Workspace,
): PermissionRequest[] {
  const { folder, path } = workspace.locate(given)
  const free = kind === 'read' || folder === workspace.scratchpad
  const requests: PermissionRequest[] = [free ? { kind: 'read' } : { kind, rule: 'edit' }]
  if (isSensitive(path)) requests.push({ kind: 'sensitive', reason: SENSITIVE })
  if (isOutside(path, folder.path)) requests.push({ kind: 'outside', reason: 'Outside the folder' })
  return requests
}

const editRequests = (args: Record<string, unknown>, workspace: Workspace) =>
  fileRequests('edit', str(args['path']), workspace)

/** Reads a file by its path in the workspace and remembers when it last changed. */
async function readTracked(tc: HostToolContext, given: string) {
  const { folder, path } = tc.workspace.locate(given)
  const file = await readText(folder.path, path)
  return { ...file, folder, shown: tc.workspace.show(folder, file.path) }
}

async function writeTracked(
  tc: HostToolContext,
  given: string,
  content: string,
  expectedMtime?: number,
) {
  const { folder, path } = tc.workspace.locate(given)
  const seen = expectedMtime ?? tc.reads.get(tc.workspace.show(folder, path)) ?? 0
  const stamp = await writeText(folder.path, path, content, seen)
  const shown = tc.workspace.show(folder, stamp.path)
  tc.reads.set(shown, stamp.mtime)
  return shown
}

const listed = ({ entries, truncated }: FileList, empty: string) =>
  entries.length ? entries.join('\n') + (truncated ? TRUNCATED : '') : empty

/** Lists a path of the workspace; with several folders, "." is all of them. */
export async function listWorkspace(
  workspace: Workspace,
  given: string,
  depth: number,
): Promise<FileList> {
  const everything = workspace.folders.length > 1 && given === '.'
  const targets = everything
    ? workspace.folders.map((folder) => ({ folder, path: '.' }))
    : [workspace.locate(given)]
  return gather(targets, async ({ folder, path }) => {
    const { entries, truncated } = await listFiles(folder.path, path, depth)
    return { entries: entries.map((e) => workspace.show(folder, e)), truncated }
  })
}

async function gather<T>(targets: T[], list: (target: T) => Promise<FileList>): Promise<FileList> {
  const lists = await Promise.all(targets.map(list))
  return {
    entries: lists.flatMap((l) => l.entries),
    truncated: lists.some((l) => l.truncated),
  }
}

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
    name: LIST_DIR,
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
      const path = str(args['path']) || '.'
      return listed(
        await listWorkspace(tc.workspace, path, int(args['depth'], 2)),
        '[Empty folder]',
      )
    },
  },
  {
    name: READ_FILE,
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
    requests: (args, workspace) => fileRequests('read', str(args['path']), workspace),
    async run(args, tc) {
      const file = await readTracked(tc, str(args['path']))
      tc.reads.set(file.shown, file.mtime)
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
      const { workspace } = tc
      const targets = workspace.match(str(args['pattern']))
      const files = await gather(targets, async ({ folder, pattern }) => {
        const { entries, truncated } = await globFiles(folder.path, pattern)
        return { entries: entries.map((e) => workspace.show(folder, e)), truncated }
      })
      return listed(files, '[No files]')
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
      const { workspace } = tc
      const targets = workspace.match(str(args['glob']))
      const found = await gather(targets, async ({ folder, pattern }) => {
        const result = await grepFiles(folder.path, str(args['pattern']), pattern)
        const lines = result.matches.map(
          (m) => `${workspace.show(folder, m.path)}:${m.line}: ${m.text}`,
        )
        return { entries: lines, truncated: result.truncated }
      })
      return listed(found, '[No matches]')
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
      return `Wrote ${await writeTracked(tc, str(args['path']), str(args['content']))}`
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
      const path = str(args['path'])
      const file = await readTracked(tc, path)
      const seen = tc.reads.get(file.shown)
      if (seen === undefined) throw new Error(`Read ${file.shown} before editing it`)
      if (file.mtime !== seen) {
        throw new Error(`${file.shown} changed since it was read. Read it again.`)
      }
      const edit = replaceText(
        file.content,
        str(args['old_string']),
        str(args['new_string']),
        args['replace_all'] === true,
      )
      const shown = await writeTracked(tc, path, edit.content, file.mtime)
      const count = edit.count > 1 ? ` (${edit.count} places)` : ''
      return `Edited ${shown}${count}${edit.fuzzy ? '. Matched ignoring whitespace.' : ''}`
    },
  },
  {
    name: 'run_command',
    description:
      'Run a shell command and return its output and exit code. Every command starts in the primary folder, or in the one named in folder: a cd does not carry over to the next command. It cannot read input; use non-interactive flags. Background processes are stopped when it ends.',
    effect: 'exec',
    parameters: {
      type: 'object',
      properties: {
        command: { type: 'string' },
        folder: {
          type: 'string',
          description: 'Name of an additional folder to run in. Default: the primary folder',
        },
        timeout: { type: 'integer', description: 'Seconds' },
      },
      required: ['command'],
    },
    requests(args, workspace) {
      const { folders, scratchpad } = workspace
      const roots = [...folders, ...(scratchpad ? [scratchpad] : [])].map((f) => f.path)
      const cwd = workspace.byName(str(args['folder'])).path
      const cmd = analyzeCommand(str(args['command']), cwd, roots)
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
        root: tc.workspace.byName(str(args['folder'])).path,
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
    name: READ_SKILL,
    description:
      'Load a skill: instructions for one kind of task. Set file to read another file the skill refers to.',
    effect: 'read',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        file: { type: 'string', description: 'Path in the skill folder. Default: SKILL.md' },
      },
      required: ['name'],
    },
    requests: (args) => [
      { kind: 'read' },
      ...(isSensitive(str(args['file']))
        ? [{ kind: 'sensitive' as const, reason: SENSITIVE }]
        : []),
    ],
    async run(args, tc) {
      const name = str(args['name'])
      const skill = tc.skills.find((s) => s.name === name)
      if (!skill) throw new Error(`Unknown skill: ${name}`)
      const content = await skill.read(str(args['file']) || 'SKILL.md')
      return skill.folder ? `Skill folder: ${skill.folder}\n\n${content}` : content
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
