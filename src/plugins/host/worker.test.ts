import type {
  CommandContext,
  CommandSpec,
  ModeSpec,
  PluginManifest,
  RunContext,
  ToolContext,
  ToolSpec,
  ViewSpec,
} from '@plugins/sdk'
import { describe, expect, it, vi } from 'vite-plus/test'

import type { ApiCall } from './methods'
import { vmSpawn } from './testWorker'
import { workerPlugin } from './worker'

const manifest: PluginManifest = {
  id: 'test.local',
  name: 'Local',
  description: '',
  publisher: 'Test',
  version: '1.0.0',
  host: '^1.0.0',
  permissions: [],
  main: 'main.js',
  contributes: { modes: [], settings: [] },
}

async function start(code: string, api: ApiCall = async () => null) {
  const modes: Record<string, ModeSpec> = {}
  const tools: Record<string, ToolSpec> = {}
  const commands: Record<string, CommandSpec> = {}
  const views: Record<string, ViewSpec> = {}
  const plugin = workerPlugin(manifest, code, vmSpawn)
  await plugin.activate({
    modes: { register: (m) => (modes[m.id] = m) },
    tools: { register: (t) => (tools[t.name] = t) },
    commands: { register: (c) => (commands[c.id] = c) },
    views: { register: (v) => (views[v.id] = v) },
    api,
  })
  return { plugin, modes, tools, commands, views }
}

const toolContext = (signal = new AbortController().signal) => {
  const output = vi.fn()
  const todos = vi.fn(async () => {})
  const callTool = vi.fn(async () => ({ ok: true, result: 'nested' }))
  const tc: ToolContext = {
    root: '/work',
    folders: [],
    signal,
    output,
    todos,
    plan: vi.fn(),
    tools: { call: callTool },
  }
  return { tc, output, todos, callTool }
}

describe('worker plugins', () => {
  it('registers tools and commands and runs them through messages', async () => {
    const { tools, commands } = await start(`
      module.exports = {
        activate(ctx) {
          ctx.tools.register({
            name: 'shout',
            description: 'Upper-cases text',
            effect: 'none',
            parameters: { type: 'object', properties: { text: { type: 'string' } } },
            run(args, tc) { tc.output('working'); return args.text.toUpperCase() + ' in ' + tc.root },
          })
          ctx.commands.register({
            id: 'count',
            label: 'Count messages',
            menus: ['chat'],
            async run(c) { c.notify(c.chat.messages.length + ' messages'); await c.copy(c.chat.title) },
          })
        },
      }
    `)
    const { tc, output } = toolContext()
    await expect(tools['shout']?.run({ text: 'hi' }, tc)).resolves.toBe('HI in /work')
    expect(output).toHaveBeenCalledWith('working')
    expect(tools['shout']).toMatchObject({ effect: 'none', description: 'Upper-cases text' })

    const notify = vi.fn()
    const copy = vi.fn(async () => {})
    const cc: CommandContext = {
      chat: { id: 'c', title: 'Trip', mode: 'chat', messages: [] },
      message: null,
      notify,
      copy,
      newChat: vi.fn(async () => {}),
    }
    expect(commands['count']).toMatchObject({ label: 'Count messages', menus: ['chat'] })
    await commands['count']?.run(cc)
    expect(notify).toHaveBeenCalledWith('0 messages')
    expect(copy).toHaveBeenCalledWith('Trip')
  })

  it('removes network APIs before the plugin runs', async () => {
    const { tools } = await start(`
      exports.activate = (ctx) => ctx.tools.register({
        name: 'probe',
        parameters: { type: 'object', properties: {} },
        run: () => [typeof fetch, typeof self.fetch, typeof XMLHttpRequest, typeof importScripts].join(),
      })
    `)
    await expect(tools['probe']?.run({}, toolContext().tc)).resolves.toBe(
      'undefined,undefined,undefined,undefined',
    )
  })

  it('reports plugin errors and rejects invalid contributions', async () => {
    await expect(start('throw new Error("boom")')).rejects.toThrow('boom')
    await expect(start('module.exports = {}')).rejects.toThrow(/export an object with activate/)
    await expect(
      start(`exports.activate = (c) => c.tools.register({ name: 'bad name', run() {},
        parameters: { type: 'object', properties: {} } })`),
    ).rejects.toThrow('Invalid tool name: bad name')
    await expect(
      start(
        `exports.activate = (c) => c.commands.register({ id: 'x', label: 'X', menus: ['toolbar'], run() {} })`,
      ),
    ).rejects.toThrow('Command x has unknown menus')
    await expect(
      start(`exports.activate = (c) => c.views.register({ id: 'v', title: ' ', html: '' })`),
    ).rejects.toThrow('View v needs a title')
  })

  it('passes tool errors back and cancels calls on stop or deactivate', async () => {
    const { plugin, tools } = await start(`
      exports.activate = (ctx) => {
        ctx.tools.register({ name: 'fail', parameters: { type: 'object', properties: {} },
          run() { throw new Error('nope') } })
        ctx.tools.register({ name: 'wait', parameters: { type: 'object', properties: {} },
          run: () => new Promise(() => {}) })
      }
    `)
    await expect(tools['fail']?.run({}, toolContext().tc)).rejects.toThrow('nope')

    const controller = new AbortController()
    const stopped = tools['wait']?.run({}, toolContext(controller.signal).tc)
    controller.abort(new Error('Stopped'))
    await expect(stopped).rejects.toThrow('Stopped')

    const pending = tools['wait']?.run({}, toolContext().tc)
    plugin.deactivate?.()
    await expect(pending).rejects.toThrow('Plugin stopped')
    await expect(tools['wait']?.run({}, toolContext().tc)).rejects.toThrow('Local is not running')
  })

  it('registers views and passes messages both ways', async () => {
    const { views } = await start(`
      exports.activate = (ctx) => ctx.views.register({
        id: 'counter', title: 'Counter', html: '<p>Hi</p>',
        onMessage(message, view) { view.post({ length: message.text.length }) },
      })
    `)
    expect(views['counter']).toMatchObject({ title: 'Counter', html: '<p>Hi</p>' })
    const post = vi.fn()
    await views['counter']?.onMessage?.({ text: 'hello' }, { post })
    expect(post).toHaveBeenCalledWith({ length: 5 })
  })

  it('runs a mode against the live run and returns values from the app', async () => {
    const { modes } = await start(`
      exports.activate = (ctx) => ctx.modes.register({ id: 'echo', async run(run) {
        const last = (await run.messages()).at(-1)
        run.write(last.content + ' ' + (await run.permission()) + ' ' + run.root)
        const outcome = await run.tools.call({ id: '1', name: 'grep', args: '{}' })
        run.write(outcome.result)
        run.finish('done')
      } })
    `)
    const write = vi.fn()
    const finish = vi.fn()
    const run: RunContext = {
      signal: new AbortController().signal,
      root: '/work',
      folders: [],
      temporary: false,
      scratchpad: '',
      permission: async () => 'plan',
      messages: async () => [{ id: 'm', role: 'user', content: 'hi' }],
      readFile: async () => null,
      skills: async () => [],
      listDir: async () => [],
      write,
      model: { turn: async () => ({ toolCalls: [], finishReason: null }) },
      tools: { list: async () => [], call: async ({ name }) => ({ ok: true, result: name }) },
      finish,
    }
    await modes['echo']?.run(run)
    expect(write.mock.calls).toEqual([['hi plan /work'], ['grep']])
    expect(finish).toHaveBeenCalledWith('done')
  })

  it('reaches the app through the API and gets its errors', async () => {
    const api = vi.fn<ApiCall>(async (method) => {
      if (method === 'chats.list') throw new Error('No permission')
      return { stored: true }
    })
    const { tools } = await start(
      `exports.activate = async (ctx) => {
        const saved = await ctx.storage.get('x')
        ctx.tools.register({ name: 'probe', parameters: { type: 'object', properties: {} },
          run: async () => saved.stored + ' ' + (await ctx.chats.list().catch((e) => e.message)) })
      }`,
      api,
    )
    expect(api).toHaveBeenCalledWith('storage.get', ['x'], expect.any(AbortSignal))
    await expect(tools['probe']?.run({}, toolContext().tc)).resolves.toBe('true No permission')
  })

  it('keeps direct writes, commands and web access out of runs', async () => {
    const api = vi.fn<ApiCall>(async () => null)
    const { tools, commands } = await start(
      `exports.activate = (ctx) => {
        const write = () => ctx.files.write('/work', 'a', 'b')
        ctx.tools.register({ name: 'direct', parameters: { type: 'object', properties: {} }, run: write })
        ctx.tools.register({ name: 'nested', parameters: { type: 'object', properties: {} },
          run: async (args, tool) => (await tool.tools.call('write_file', { path: 'a' })).result })
        ctx.commands.register({ id: 'write', label: 'Write', run: write })
      }`,
      api,
    )
    const { tc, callTool } = toolContext()
    await expect(tools['direct']?.run({}, tc)).rejects.toThrow('Use tools.call instead')
    expect(api).not.toHaveBeenCalled()
    await expect(tools['nested']?.run({}, tc)).resolves.toBe('nested')
    expect(callTool).toHaveBeenCalledWith('write_file', { path: 'a' })
    await commands['write']?.run({
      chat: null,
      message: null,
      notify: vi.fn(),
      copy: vi.fn(async () => {}),
      newChat: vi.fn(async () => {}),
    })
    expect(api).toHaveBeenCalledOnce()
  })

  it('lets only network tools use the web during their call', async () => {
    const api = vi.fn<ApiCall>(async () => null)
    const { tools } = await start(
      `exports.activate = (ctx) => {
        const parameters = { type: 'object', properties: {} }
        const run = () => ctx.web.fetch('https://example.com')
        ctx.tools.register({ name: 'online', effect: 'network', parameters, run })
        ctx.tools.register({ name: 'sneaky', effect: 'none', parameters, run })
        ctx.tools.register({ name: 'shell', effect: 'network', parameters,
          run: () => ctx.process.start('sh') })
      }`,
      api,
    )
    const { tc } = toolContext()
    await tools['online']?.run({}, tc)
    expect(api).toHaveBeenCalledOnce()
    await expect(tools['sneaky']?.run({}, tc)).rejects.toThrow('Use tools.call instead')
    await expect(tools['shell']?.run({}, tc)).rejects.toThrow('Use tools.call instead')
  })

  it('accepts tools, but nothing else, after it started', async () => {
    const { tools, commands } = await start(
      `exports.activate = (ctx) => {
        const parameters = { type: 'object', properties: {} }
        void ctx.settings.get('late').then(() => {
          ctx.tools.register({ name: 'late', parameters, run: () => 'here' })
          ctx.commands.register({ id: 'late', label: 'Late', run() {} })
        }).catch(() => {})
      }`,
    )
    await vi.waitFor(() => expect(tools['late']).toBeDefined())
    await expect(tools['late']?.run({}, toolContext().tc)).resolves.toBe('here')
    expect(commands).toEqual({})
  })

  it('rejects todos that are not well formed', async () => {
    const { tools } = await start(`
      exports.activate = (ctx) => ctx.tools.register({ name: 'todo',
        parameters: { type: 'object', properties: {} },
        run: (args, tool) => tool.todos(args.items) })
    `)
    const { tc, todos } = toolContext()
    await expect(tools['todo']?.run({ items: [{ text: 'a' }] }, tc)).rejects.toThrow('Each todo')
    await tools['todo']?.run({ items: [{ text: 'a', status: 'done', extra: 1 }] }, tc)
    expect(todos).toHaveBeenCalledWith([{ text: 'a', status: 'done' }])
  })
})
