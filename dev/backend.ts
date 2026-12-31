import type { Channel, InvokeArgs, InvokeOptions } from '@tauri-apps/api/core'
import { mockIPC, mockWindows } from '@tauri-apps/api/mocks'

import type { ChatBody } from '@/lib/openai'
import { pluginData, pluginFiles } from '@/plugins/host/testData'

import * as files from './files'
import { reply } from './mcp'
import { answer, json, type FakeResponse } from './model'
import { DEMO_FOLDER, scenarios } from './scenarios'

interface Internals {
  invoke: (cmd: string, args?: InvokeArgs, options?: InvokeOptions) => Promise<unknown>
  runCallback: (id: number, data: unknown) => void
}

const PROVIDER = {
  id: 'demo',
  name: 'Demo',
  base_url: 'http://localhost/v1',
  headers_json: '{}',
  models_json: JSON.stringify(Object.keys(scenarios)),
  context_limits_json: '{}',
  model_id: null,
  defaults_json: '{"webSearch":true}',
}

const AGENT = {
  id: 'simplellm.agent',
  enabled: 1,
  settings_json: '{}',
  granted_json: '["model","workspace:read","workspace:write","process:exec","web"]',
}

const MCP = {
  id: 'simplellm.mcp',
  enabled: 1,
  settings_json: '{}',
  granted_json: '["process:exec","web"]',
}

const MCP_SERVERS = JSON.stringify(
  { mcpServers: { tickets: { command: 'demo-tickets' } } },
  null,
  2,
)

const SEARCH_RESULTS = ['rain', 'weather'].map((name) => ({
  url: `https://example.com/${name}`,
  title: `About ${name}`,
  description: `A page about ${name}`,
}))

const COMMAND_OUTPUT = ['Running 2 tests\n', '✓ knows 2024\n', '✓ knows 1900\n']

export const requests: ChatBody[] = []
export const speed = { delay: 30 }

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const internals = () => Reflect.get(window, '__TAURI_INTERNALS__') as Internals

const sent = new Map<number, { url: string; body: string }>()
const streams = new Map<number, string[]>()
let lastId = 0

function respond(url: string, body: string): FakeResponse {
  if (url.endsWith('/models')) return json({ data: Object.keys(scenarios).map((id) => ({ id })) })
  if (!url.endsWith('/chat/completions')) return json({ data: { web: SEARCH_RESULTS } })
  const request = JSON.parse(body) as ChatBody
  requests.push(request)
  return answer(request)
}

function packed(chunk: string | undefined): ArrayBuffer {
  const bytes = new TextEncoder().encode(chunk ?? '')
  return new Uint8Array([...bytes, chunk === undefined ? 1 : 0]).buffer
}

/** Tauri's own mock does not pass on the options, which hold the URL. */
async function http(cmd: string, args: InvokeArgs | undefined, options?: InvokeOptions) {
  const { rid = 0 } = args as { rid?: number }
  switch (cmd) {
    case 'plugin:http|fetch': {
      const config = new Headers(options?.headers).get('client-config') ?? ''
      const { url } = JSON.parse(decodeURIComponent(config)) as { url: string }
      sent.set(++lastId, { url, body: new TextDecoder().decode(args as Uint8Array) })
      return lastId
    }
    case 'plugin:http|fetch_send': {
      const { url, body } = sent.get(rid) ?? { url: '', body: '' }
      const { status, chunks } = respond(url, body)
      streams.set(++lastId, chunks)
      await sleep(speed.delay * 10)
      return { status, statusText: '', url, headers: [], rid: lastId }
    }
    case 'plugin:http|fetch_read_body':
      await sleep(speed.delay)
      return packed(streams.get(rid)?.shift())
    default:
      return null
  }
}

function select(query: string): unknown[] {
  if (query.includes('FROM providers')) return [PROVIDER]
  if (query.includes('FROM plugin_state')) return [AGENT, MCP]
  return []
}

async function runCommand(output: Channel<string>) {
  for (const [index, message] of COMMAND_OUTPUT.entries()) {
    await sleep(speed.delay * 10)
    internals().runCallback(output.id, { index, message })
  }
  return { code: 0, timedOut: false }
}

interface Args {
  root: string
  path: string
  query: string
  content: string
  pattern: string
  depth: number
  from: string
  onOutput: Channel<string>
  id: string
  text: string
  onEvent: Channel<object>
  trees?: { from: string; to?: string }
}

const nothing = () => null

const programs = new Map<string, { output: Channel<object>; sent: number }>()

function writeProgram(id: string, text: string) {
  const program = programs.get(id)
  const line = reply(text)
  if (program && line) {
    internals().runCallback(program.output.id, { index: program.sent++, message: { line } })
  }
  return null
}

const COMMANDS: Record<string, (args: Args) => unknown> = {
  'plugin:sql|load': () => 'db',
  'plugin:sql|select': ({ query }) => select(query),
  'plugin:sql|execute': () => [1, 0],
  'plugin:dialog|open': () => DEMO_FOLDER,
  'plugin:dialog|save': () => '/demo/saved',
  'plugin:fs|write_file': nothing,
  'plugin:fs|write_text_file': nothing,
  'plugin:opener|open_url': nothing,
  'plugin:window|is_maximized': () => false,
  'plugin:app|version': () => '0.0.0',
  secret_get: () => 'demo',
  secret_set: nothing,
  secret_delete: nothing,
  temp_open: () => ({ folder: DEMO_FOLDER, scratchpad: '/demo/scratchpad' }),
  temp_delete: nothing,
  skill_files: () => [],
  git_branch: nothing,
  diff_files: files.changedFiles,
  diff_patch: files.patch,
  snapshot_track: files.snapshot,
  snapshot_changes: ({ root, from }) => ({
    tree: files.snapshot(),
    files: files.changedFiles({ root, trees: { from } }),
  }),
  snapshot_revert: ({ from }) => files.restore(from),
  snapshot_delete: nothing,
  proc_run: ({ onOutput }) => runCommand(onOutput),
  proc_kill: nothing,
  program_start: ({ id, onEvent }) => void programs.set(id, { output: onEvent, sent: 0 }),
  program_write: ({ id, text }) => writeProgram(id, text),
  program_stop: ({ id }) => void programs.delete(id),
  ws_read: ({ root, path }) => files.read(root, path),
  ws_write: ({ root, path, content }) => files.write(root, path, content),
  ws_list: ({ root, path, depth }) => files.list(root, path, depth),
  ws_find: ({ root, query }) => files.find(root, query),
  ws_glob: ({ root, pattern }) => files.glob(root, pattern),
  ws_grep: ({ root, pattern }) => files.grep(root, pattern),
}

function handle(cmd: string, args?: InvokeArgs): unknown {
  const command = COMMANDS[cmd]
  if (command) return command(args as unknown as Args)
  const data = pluginData(cmd, args as Record<string, string>)
  if (data === undefined) throw new Error(`dev/backend.ts has no answer for ${cmd}`)
  return data
}

export function installBackend() {
  pluginFiles.set('simplellm.mcp/config.json', JSON.stringify({ servers: MCP_SERVERS }))
  mockWindows('main')
  mockIPC(handle, { shouldMockEvents: true })
  const { invoke } = internals()
  internals().invoke = (cmd, args, options) =>
    cmd.startsWith('plugin:http|') ? http(cmd, args, options) : invoke(cmd, args, options)
}
