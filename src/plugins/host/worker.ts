import { newId, type Effect, type Todo } from '@/lib/types'
import type {
  CommandContext,
  CommandMenu,
  JsonSchema,
  Plugin,
  PluginContext,
  PluginManifest,
  ToolContext,
} from '@/plugins/sdk'

interface WorkerLike {
  send(message: unknown): void
  terminate(): void
  listen(onMessage: (data: unknown) => void, onError: (message: string) => void): void
}

export type Spawn = (source: string) => WorkerLike

const START_TIMEOUT = 5_000
const COMMAND_TIMEOUT = 30_000
const MAX_NOTIFY_CHARS = 300
const EFFECTS = new Set<unknown>(['none', 'read', 'write', 'exec', 'network'] satisfies Effect[])
const MENUS = new Set<unknown>(['palette', 'chat', 'message'] satisfies CommandMenu[])
const STATUSES = new Set<unknown>(['pending', 'active', 'done'] satisfies Todo['status'][])

// Runs before the plugin's code. The app CSP already limits workers to its own origin and IPC;
// removing these also keeps plugins from reaching IPC with fetch.
const BOOTSTRAP = String.raw`'use strict';
(() => {
  const blocked = ['fetch', 'XMLHttpRequest', 'WebSocket', 'WebSocketStream', 'EventSource',
    'WebTransport', 'importScripts', 'indexedDB', 'caches', 'Worker', 'SharedWorker',
    'BroadcastChannel', 'RTCPeerConnection', 'Request'];
  for (let o = self; o && o !== Object.prototype; o = Object.getPrototypeOf(o)) {
    for (const key of blocked) {
      if (!Object.prototype.hasOwnProperty.call(o, key)) continue;
      try { Object.defineProperty(o, key, { value: undefined, writable: false, configurable: false }); }
      catch { try { delete o[key]; } catch {} }
    }
  }
})();
const __post = self.postMessage.bind(self);
const __handlers = { tool: new Map(), command: new Map(), view: new Map() };
const __registered = [];
const __running = new Map();
const __module = { exports: {} };
let __loadError = null;
const __plain = (value) => JSON.parse(JSON.stringify(value ?? null));
const __message = (err) => String((err && err.message) || err);
const __event = (id, event, value) => __post({ type: 'event', id, event, value });
const __context = {
  tools: { register(spec) {
    if (!spec || typeof spec.run !== 'function') throw new Error('A tool needs a run function');
    __handlers.tool.set(String(spec.name), spec.run);
    __registered.push({ kind: 'tool', name: spec.name, description: spec.description,
      effect: spec.effect, parameters: __plain(spec.parameters) });
  } },
  commands: { register(spec) {
    if (!spec || typeof spec.run !== 'function') throw new Error('A command needs a run function');
    __handlers.command.set(String(spec.id), spec.run);
    __registered.push({ kind: 'command', id: spec.id, label: spec.label, menus: __plain(spec.menus) });
  } },
  views: { register(spec) {
    if (!spec || typeof spec.html !== 'string') throw new Error('A view needs html');
    __handlers.view.set(String(spec.id), typeof spec.onMessage === 'function' ? spec.onMessage : () => {});
    __registered.push({ kind: 'view', id: spec.id, title: spec.title, html: spec.html });
  } },
  modes: { register() { throw new Error('Local plugins cannot add modes yet'); } },
};
self.onmessage = async (event) => {
  const m = event.data || {};
  if (m.type === 'activate') {
    try {
      if (__loadError) throw __loadError;
      const exported = __module.exports;
      const plugin = exported && (exported.default || exported);
      if (!plugin || typeof plugin.activate !== 'function') {
        throw new Error('main.js must export an object with activate(context)');
      }
      await plugin.activate(__context);
      __post({ type: 'ready', registrations: __registered });
    } catch (err) { __post({ type: 'failed', error: __message(err) }); }
    return;
  }
  if (m.type === 'abort') { __running.get(m.id)?.abort(); return; }
  if (m.type !== 'call') return;
  const controller = new AbortController();
  __running.set(m.id, controller);
  try {
    const run = __handlers[m.kind] && __handlers[m.kind].get(m.name);
    if (!run) throw new Error('Unknown ' + m.kind + ': ' + m.name);
    const c = m.context || {};
    const value = m.kind === 'tool'
      ? await run(m.args, { root: c.root, signal: controller.signal,
          output: (chunk) => __event(m.id, 'output', String(chunk)),
          todos: (list) => __event(m.id, 'todos', __plain(list)),
          plan: (markdown) => __event(m.id, 'plan', String(markdown)) })
      : m.kind === 'view'
      ? await run(m.args, { post: (message) => __event(m.id, 'post', __plain(message)) })
      : await run({ chat: c.chat || null, message: c.message || null,
          notify: (text) => __event(m.id, 'notify', String(text)),
          copy: async (text) => __event(m.id, 'copy', String(text)),
          newChat: async (mode) => __event(m.id, 'newChat', String(mode)) });
    __post({ type: 'result', id: m.id, ok: true, value: value === undefined ? '' : String(value) });
  } catch (err) {
    __post({ type: 'result', id: m.id, ok: false, error: __message(err) });
  } finally { __running.delete(m.id); }
};
`

const workerSource = (code: string) =>
  `${BOOTSTRAP}\ntry { (function (module, exports) {\n${code}\n}).call(undefined, __module, __module.exports); } catch (err) { __loadError = err; }\n`

const spawnWorker: Spawn = (source) => {
  const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }))
  const worker = new Worker(url)
  return {
    send: (message) => worker.postMessage(message, []),
    terminate: () => {
      worker.terminate()
      URL.revokeObjectURL(url)
    },
    listen(onMessage, onError) {
      worker.addEventListener('message', (e: MessageEvent<unknown>) => onMessage(e.data))
      worker.addEventListener('error', (e) => onError(e.message))
    },
  }
}

const str = (v: unknown, fallback = '') => (typeof v === 'string' ? v : fallback)

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

function parseSchema(value: unknown, tool: string): JsonSchema {
  if (!isRecord(value) || value['type'] !== 'object' || !isRecord(value['properties'])) {
    throw new Error(`Tool ${tool} needs parameters of type "object" with properties`)
  }
  return value as unknown as JsonSchema
}

const isTodos = (v: unknown): v is Todo[] =>
  Array.isArray(v) &&
  v.every((t) => isRecord(t) && typeof t['text'] === 'string' && STATUSES.has(t['status']))

type Events = (event: string, value: unknown) => void

interface Pending {
  resolve(value: string): void
  reject(error: Error): void
  events: Events
}

/** A plugin whose code runs in a Web Worker and reaches the app only through messages. */
export function workerPlugin(manifest: PluginManifest, code: string, spawn = spawnWorker): Plugin {
  let worker: WorkerLike | null = null
  const calls = new Map<string, Pending>()

  function stop(reason: string) {
    worker?.terminate()
    worker = null
    for (const c of calls.values()) c.reject(new Error(reason))
    calls.clear()
  }

  function receive(data: unknown, started: (m: Record<string, unknown>) => void) {
    if (!isRecord(data)) return
    if (data['type'] === 'ready' || data['type'] === 'failed') return started(data)
    const c = calls.get(String(data['id']))
    if (!c) return
    if (data['type'] === 'event') c.events(String(data['event']), data['value'])
    if (data['type'] !== 'result') return
    calls.delete(String(data['id']))
    if (data['ok'] === true) c.resolve(str(data['value']))
    else c.reject(new Error(str(data['error'], 'Plugin error')))
  }

  function call(
    message: { kind: 'tool' | 'command' | 'view'; name: string; args?: unknown; context?: unknown },
    events: Events,
    signal: AbortSignal,
  ): Promise<string> {
    const w = worker
    if (!w) return Promise.reject(new Error(`${manifest.name} is not running`))
    const id = newId()
    return new Promise((resolve, reject) => {
      const abort = () => {
        calls.delete(id)
        w.send({ type: 'abort', id })
        reject(signal.reason as Error)
      }
      if (signal.aborted) return abort()
      signal.addEventListener('abort', abort, { once: true })
      const done = () => signal.removeEventListener('abort', abort)
      calls.set(id, {
        resolve: (v) => (done(), resolve(v)),
        reject: (e) => (done(), reject(e)),
        events,
      })
      w.send({ type: 'call', id, ...message })
    })
  }

  function register(ctx: PluginContext, raw: unknown) {
    if (!isRecord(raw)) throw new Error('Invalid registration')
    if (raw['kind'] === 'tool') {
      const name = String(raw['name'])
      if (!/^[a-zA-Z0-9_-]{1,64}$/.test(name)) throw new Error(`Invalid tool name: ${name}`)
      const effect = (raw['effect'] ?? 'none') as Effect
      if (!EFFECTS.has(effect)) throw new Error(`Tool ${name} has an unknown effect`)
      ctx.tools.register({
        name,
        description: str(raw['description']).slice(0, 2000),
        effect,
        parameters: parseSchema(raw['parameters'], name),
        run: (args, tc: ToolContext) =>
          call(
            { kind: 'tool', name, args, context: { root: tc.root } },
            (event, value) => {
              if (event === 'output') tc.output(String(value))
              if (event === 'plan') tc.plan(String(value))
              if (event === 'todos' && isTodos(value)) tc.todos(value)
            },
            tc.signal,
          ),
      })
      return
    }
    const id = String(raw['id'])
    if (!/^[a-zA-Z0-9-]{1,64}$/.test(id))
      throw new Error(`Invalid ${String(raw['kind'])} id: ${id}`)
    if (raw['kind'] === 'view') {
      const title = str(raw['title']).slice(0, 80)
      if (!title.trim()) throw new Error(`View ${id} needs a title`)
      ctx.views.register({
        id,
        title,
        html: str(raw['html']),
        onMessage: async (message, view) => {
          await call(
            { kind: 'view', name: id, args: message },
            (event, value) => event === 'post' && view.post(value),
            AbortSignal.timeout(COMMAND_TIMEOUT),
          )
        },
      })
      return
    }
    const menus = raw['menus'] ?? ['palette']
    if (!Array.isArray(menus) || !menus.every((m) => MENUS.has(m))) {
      throw new Error(`Command ${id} has unknown menus`)
    }
    const label = str(raw['label']).slice(0, 80)
    if (!label.trim()) throw new Error(`Command ${id} needs a label`)
    ctx.commands.register({
      id,
      label,
      menus: menus as CommandMenu[],
      run: async (cc: CommandContext) => {
        await call(
          { kind: 'command', name: id, context: { chat: cc.chat, message: cc.message } },
          (event, value) => {
            const text = String(value)
            if (event === 'notify') cc.notify(text.slice(0, MAX_NOTIFY_CHARS))
            if (event === 'copy') void cc.copy(text)
            if (event === 'newChat') void cc.newChat(text)
          },
          AbortSignal.timeout(COMMAND_TIMEOUT),
        )
      },
    })
  }

  return {
    manifest,
    async activate(ctx) {
      stop('Plugin restarted')
      const w = spawn(workerSource(code))
      worker = w
      const ready = await new Promise<Record<string, unknown>>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Plugin did not start')), START_TIMEOUT)
        w.listen(
          (data) =>
            receive(data, (m) => {
              clearTimeout(timer)
              resolve(m)
            }),
          (message) => {
            clearTimeout(timer)
            reject(new Error(message || 'Plugin crashed'))
            stop('Plugin crashed')
          },
        )
        w.send({ type: 'activate' })
      }).catch((e: unknown) => {
        stop('Plugin failed to start')
        throw e
      })
      if (ready['type'] === 'failed') {
        stop('Plugin failed to start')
        throw new Error(String(ready['error']))
      }
      const registrations = Array.isArray(ready['registrations']) ? ready['registrations'] : []
      for (const r of registrations) register(ctx, r)
    },
    deactivate: () => stop('Plugin stopped'),
  }
}
