/// <reference types="node" />
import vm from 'node:vm'

import { describe, expect, it, vi } from 'vite-plus/test'

import type {
  CommandContext,
  CommandSpec,
  PluginContext,
  PluginManifest,
  ToolContext,
  ToolSpec,
  ViewSpec,
} from '@/plugins/sdk'

import { workerPlugin, type Spawn } from './worker'

const manifest: PluginManifest = {
  id: 'test.local',
  name: 'Local',
  description: '',
  publisher: 'Test',
  version: '1.0.0',
  host: '^1.0.0',
  permissions: [],
  contributes: {},
}

/** Runs the worker source in a separate V8 context whose global stands in for a worker's `self`. */
const ignore = () => {}

const vmSpawn: Spawn = (source) => {
  let onMessage: (data: unknown) => void = ignore
  const context = vm.createContext({ AbortController, queueMicrotask, console })
  context['postMessage'] = (m: unknown) => queueMicrotask(() => onMessage(structuredClone(m)))
  // Like WorkerGlobalScope: some network APIs are own properties, others are on the prototype.
  vm.runInContext(
    `globalThis.self = globalThis
     globalThis.fetch = () => 'leak'
     const scope = Object.create(Object.getPrototypeOf(globalThis))
     scope.XMLHttpRequest = class {}
     scope.importScripts = () => {}
     Object.setPrototypeOf(globalThis, scope)`,
    context,
  )
  vm.runInContext(source, context)
  return {
    send: (m) =>
      queueMicrotask(() => {
        const handler = context['onmessage'] as ((e: { data: unknown }) => void) | undefined
        handler?.({ data: structuredClone(m) })
      }),
    terminate: () => (onMessage = ignore),
    listen: (handler) => (onMessage = handler),
  }
}

async function start(code: string) {
  const tools: Record<string, ToolSpec> = {}
  const commands: Record<string, CommandSpec> = {}
  const views: Record<string, ViewSpec> = {}
  const ctx: PluginContext = {
    modes: { register: () => {} },
    tools: { register: (t) => (tools[t.name] = t) },
    commands: { register: (c) => (commands[c.id] = c) },
    views: { register: (v) => (views[v.id] = v) },
  }
  const plugin = workerPlugin(manifest, code, vmSpawn)
  await plugin.activate(ctx)
  return { plugin, tools, commands, views }
}

const toolContext = (signal = new AbortController().signal) => {
  const output = vi.fn()
  const tc: ToolContext = { root: '/work', signal, output, todos: vi.fn(), plan: vi.fn() }
  return { tc, output }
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
    await expect(
      start(`exports.activate = (c) => c.modes.register({ id: 'm', run() {} })`),
    ).rejects.toThrow('Local plugins cannot add modes yet')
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
})
