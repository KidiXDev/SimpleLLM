import type { ToolContext, ToolSpec } from '@plugins/sdk'
import { describe, expect, it, vi } from 'vite-plus/test'

import { parseManifest } from '@/plugins/host/manifest'
import type { ApiCall } from '@/plugins/host/methods'
import { vmSpawn } from '@/plugins/host/testWorker'
import { workerPlugin } from '@/plugins/host/worker'

import code from './main.js?raw'
import manifest from './manifest.json?raw'

interface Request {
  id?: number
  method: string
  params: Record<string, unknown>
}

type Reply = { result: unknown } | { error: { message: string } }
type Server = (request: Request) => Reply

const text = (value: string) => ({ result: { content: [{ type: 'text', text: value }] } })
const refused = { error: { message: 'Method not found' } }

const tickets: Server = ({ method, params }) => {
  if (method === 'initialize') return { result: { protocolVersion: '2025-06-18' } }
  if (method === 'tools/list') {
    return params['cursor']
      ? { result: { tools: [{ name: 'close.all' }] } }
      : { result: { tools: [{ name: 'open', inputSchema: { type: 'object' } }], nextCursor: '2' } }
  }
  if (method !== 'tools/call') return refused
  if (params['name'] === 'open') return text(`Opened ${JSON.stringify(params['arguments'])}`)
  return { result: { isError: true, content: [{ type: 'text', text: 'Not allowed' }] } }
}

const ignore = () => {}

function fakeProgram(server: Server) {
  const lines: string[] = ['Listening on stdio']
  const received: Request[] = []
  let wake = ignore
  return {
    received,
    say(message: object) {
      lines.push(JSON.stringify(message))
      wake()
    },
    write(line: string) {
      const request = JSON.parse(line) as Request
      received.push(request)
      if (request.method && request.id !== undefined) {
        this.say({ id: request.id, ...server(request) })
      }
    },
    async read(): Promise<string> {
      while (!lines.length) await new Promise<void>((resolve) => (wake = resolve))
      return lines.shift() ?? ''
    },
  }
}

function statelessFetch(
  url: string,
  { headers, body }: { headers: Record<string, string>; body: string },
) {
  const request = JSON.parse(body) as Request
  if (url.includes('locked')) return { status: 401, headers: {}, body: '{"error":"no"}' }
  const meta = request.params['_meta'] as Record<string, unknown> | undefined
  const version = meta?.['io.modelcontextprotocol/protocolVersion']
  const known = version === '2026-07-28' && headers['MCP-Protocol-Version'] === version
  const answer = known && request.method === 'server/discover' ? { result: {} } : tickets(request)
  return {
    status: known ? 200 : 400,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: request.id, ...(known ? answer : refused) }),
  }
}

const context = (signal = new AbortController().signal) => ({ signal }) as unknown as ToolContext

async function start(mcpServers: object, methods: Partial<Record<string, unknown>>) {
  const tools: Record<string, ToolSpec> = {}
  const notify = vi.fn()
  const all = {
    'settings.get': () => JSON.stringify({ mcpServers }),
    'ui.notify': notify,
    ...methods,
  } as Record<string, (...args: unknown[]) => unknown>
  const api: ApiCall = async (method, args) => all[method]?.(...args) ?? null
  await workerPlugin(parseManifest(manifest), code, vmSpawn).activate({
    modes: { register: vi.fn() },
    tools: { register: (tool) => (tools[tool.name] = tool) },
    commands: { register: vi.fn() },
    views: { register: vi.fn() },
    api,
  })
  return { tools, notify }
}

function withProgram(server: Server) {
  const program = fakeProgram(server)
  const stop = vi.fn()
  const methods = {
    'process.start': () => 'p1',
    'process.write': (_id: string, line: string) => program.write(line),
    'process.read': () => program.read(),
    'process.stop': stop,
  }
  return { program, stop, methods }
}

describe('MCP plugin', () => {
  it('offers the tools of a program and passes on answers and errors', async () => {
    const { program, methods } = withProgram(tickets)
    const { tools } = await start({ 'my tickets': { command: 'tickets' } }, methods)
    await vi.waitFor(() => expect(Object.keys(tools)).toHaveLength(2))

    const open = tools['mcp__my_tickets__open']
    expect(open).toMatchObject({
      effect: 'network',
      parameters: { type: 'object', properties: {} },
    })
    await expect(open?.run({ title: 'Bug' }, context())).resolves.toBe('Opened {"title":"Bug"}')
    await expect(tools['mcp__my_tickets__close_all']?.run({}, context())).rejects.toThrow(
      'Not allowed',
    )
    expect(program.received.map((r) => r.method).slice(0, 2)).toEqual([
      'initialize',
      'notifications/initialized',
    ])
  })

  it('answers a ping that has the id of a waiting call', async () => {
    const { program, methods } = withProgram((request) => {
      if (request.method === 'tools/call') program.say({ id: request.id, method: 'ping' })
      return tickets(request)
    })
    const { tools } = await start({ tickets: { command: 'tickets' } }, methods)
    await vi.waitFor(() => expect(tools['mcp__tickets__open']).toBeDefined())
    await expect(tools['mcp__tickets__open']?.run({}, context())).resolves.toBe('Opened {}')
    expect(program.received.at(-1)).toMatchObject({ result: {} })
  })

  it('cancels a call that is stopped', async () => {
    const { program, methods } = withProgram(tickets)
    const { tools } = await start({ tickets: { command: 'tickets' } }, methods)
    await vi.waitFor(() => expect(tools['mcp__tickets__open']).toBeDefined())
    methods['process.write'] = () => {}
    const controller = new AbortController()
    const call = tools['mcp__tickets__open']?.run({}, context(controller.signal))
    controller.abort(new Error('Stopped by the user'))
    await expect(call).rejects.toThrow('Stopped by the user')
    await vi.waitFor(() => expect(program.received.at(-1)?.method).toBe('notifications/cancelled'))
  })

  it('reports a server that fails and still starts the others', async () => {
    const { methods } = withProgram(tickets)
    const { tools, notify } = await start(
      { empty: {}, off: { disabled: true }, tickets: { command: 'tickets' } },
      methods,
    )
    await vi.waitFor(() => expect(tools['mcp__tickets__open']).toBeDefined())
    expect(notify.mock.calls).toEqual([
      ['MCP server empty failed: It needs a "command" or a "url"'],
    ])
  })

  it('refuses settings that are not a server list', async () => {
    const broken = { 'settings.get': () => '{' }
    await expect(start({}, broken)).rejects.toThrow('Servers is not valid JSON')
    await expect(start([], {})).rejects.toThrow('needs an "mcpServers" object')
  })

  it('keeps the session of an address and starts a new one when it expires', async () => {
    const sessions: (string | undefined)[] = []
    let current = 0
    const fetch = (
      _url: string,
      { headers, body }: { headers: Record<string, string>; body: string },
    ) => {
      const request = JSON.parse(body) as Request
      const session = headers['Mcp-Session-Id']
      sessions.push(session)
      expect(headers['Authorization']).toBe('Bearer token')
      if (request.method === 'initialize') current++
      else if (session !== `s${current}`) return { status: 404, headers: {}, body: '' }
      const answer = JSON.stringify({ id: request.id, ...tickets(request) })
      return {
        status: 200,
        headers: { 'content-type': 'text/event-stream', 'mcp-session-id': `s${current}` },
        body: `event: message\r\ndata: {"method":"notifications/message"}\r\n\r\ndata: ${answer}\r\n\r\n`,
      }
    }
    const { tools } = await start(
      { web: { url: 'https://example.com/mcp', headers: { Authorization: 'Bearer token' } } },
      { 'web.fetch': fetch },
    )
    await vi.waitFor(() => expect(tools['mcp__web__open']).toBeDefined())
    current = 7
    await expect(tools['mcp__web__open']?.run({}, context())).resolves.toBe('Opened {}')
    expect(sessions).toEqual([undefined, 's1', 's1', 's1', 's1', undefined, 's8', 's8'])
  })

  it('talks to servers without a handshake, and names the HTTP error of others', async () => {
    const { tools, notify } = await start(
      { new: { url: 'https://example.com/mcp' }, locked: { url: 'https://example.com/locked' } },
      { 'web.fetch': statelessFetch },
    )
    await vi.waitFor(() => expect(tools['mcp__new__open']).toBeDefined())
    await expect(tools['mcp__new__open']?.run({}, context())).resolves.toBe('Opened {}')
    await vi.waitFor(() =>
      expect(notify).toHaveBeenCalledWith('MCP server locked failed: HTTP 401'),
    )
  })
})
