import type {
  ChatMessage,
  CommandContext,
  CommandMenu,
  Effect,
  JsonSchema,
  PluginManifest,
  RunContext,
  Todo,
  ToolCall,
  ToolContext,
} from '@plugins/sdk'

import { errorText } from '@/lib/notify'
import { newId } from '@/lib/types'

import { isRecord } from './manifest'
import {
  API_PERMISSIONS,
  isApiMethod,
  RUN_LIMITS,
  type ApiCall,
  type ApiMethod,
  type Contributions,
  type HostPlugin,
} from './methods'

interface WorkerLike {
  send(message: unknown): void
  terminate(): void
  listen(onMessage: (data: unknown) => void, onError: (message: string) => void): void
}

export type Spawn = (source: string) => WorkerLike

type Kind = 'mode' | 'tool' | 'command' | 'view'

const START_TIMEOUT = 5_000
// Commands and views may wait for a model, a dialog or a chat reply.
const INTERACTION_TIMEOUT = 10 * 60_000
const MAX_NOTIFY_CHARS = 300
const EFFECTS = new Set<unknown>(['none', 'read', 'write', 'exec', 'network'] satisfies Effect[])
const MENUS = new Set<unknown>(['palette', 'chat', 'message', 'composer'] satisfies CommandMenu[])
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
const __handlers = { mode: new Map(), tool: new Map(), command: new Map(), view: new Map() };
const __registered = [];
const __running = new Map();
const __waiting = new Map();
const __module = { exports: {} };
let __loadError = null;
let __started = false;
let __requests = 0;
const __plain = (value) => JSON.parse(JSON.stringify(value ?? null));
const __message = (err) => String((err && err.message) || err);
const __request = (call, method, args) => {
  const reply = new Promise((resolve, reject) => {
    const id = ++__requests;
    const plain = __plain(args);
    __waiting.set(id, { resolve, reject });
    __post({ type: 'request', id, call, method, args: plain });
  });
  reply.catch(() => {});
  return reply;
};
const __methods = (call, names) => {
  const api = {};
  for (const name of names) {
    const path = name.split('.');
    const key = path.pop();
    const area = path.reduce((parent, part) => (parent[part] ??= {}), api);
    area[key] = (...args) => __request(call, name, args);
  }
  return api;
};
const __register = (kind, id, run, contribution) => {
  if (__started && kind !== 'tool') throw new Error('Register contributions before activate finishes');
  if (typeof run !== 'function') throw new Error('A ' + kind + ' needs a run function');
  __handlers[kind].set(String(id), run);
  const registration = { kind, ...__plain(contribution) };
  if (__started) __post({ type: 'register', registration });
  else __registered.push(registration);
};
const __context = {
  modes: { register: ({ run, id }) => __register('mode', id, run, { id }) },
  tools: { register: ({ run, ...spec }) => __register('tool', spec.name, run, spec) },
  commands: { register: ({ run, ...spec }) => __register('command', spec.id, run, spec) },
  views: { register: ({ onMessage, ...spec }) => {
    if (typeof spec.html !== 'string') throw new Error('A view needs html');
    __register('view', spec.id, onMessage ?? (() => {}), spec);
  } },
  ...__methods(null, API_METHODS),
};
self.onmessage = async (event) => {
  const m = event.data || {};
  if (m.type === 'response') {
    const waiting = __waiting.get(m.id);
    __waiting.delete(m.id);
    if (!waiting) return;
    if (m.ok) waiting.resolve(m.value);
    else waiting.reject(new Error(m.error));
    return;
  }
  if (m.type === 'activate') {
    try {
      if (__loadError) throw __loadError;
      const exported = __module.exports;
      const plugin = exported && (exported.default || exported);
      if (!plugin || typeof plugin.activate !== 'function') {
        throw new Error('main.js must export an object with activate(context)');
      }
      await plugin.activate(__context);
      __started = true;
      __post({ type: 'ready', registrations: __registered });
    } catch (err) { __post({ type: 'failed', error: __message(err) }); }
    return;
  }
  if (m.type === 'abort') { __running.get(m.id)?.abort(); return; }
  if (m.type !== 'call') return;
  const controller = new AbortController();
  __running.set(m.id, controller);
  try {
    const run = __handlers[m.kind].get(m.name);
    if (!run) throw new Error('Unknown ' + m.kind + ': ' + m.name);
    const context = { ...m.context, signal: controller.signal, ...__methods(m.id, m.methods) };
    const value = 'input' in m ? await run(m.input, context) : await run(context);
    __post({ type: 'result', id: m.id, ok: true, value: value === undefined ? '' : String(value) });
  } catch (err) {
    __post({ type: 'result', id: m.id, ok: false, error: __message(err) });
  } finally { __running.delete(m.id); }
};
`.replace('API_METHODS', JSON.stringify(Object.keys(API_PERMISSIONS)))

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

function parseSchema(value: unknown, tool: string): JsonSchema {
  if (!isRecord(value) || value['type'] !== 'object' || !isRecord(value['properties'])) {
    throw new Error(`Tool ${tool} needs parameters of type "object" with properties`)
  }
  return value as unknown as JsonSchema
}

function parseTodos(value: unknown): Todo[] {
  if (!Array.isArray(value)) throw new Error('todos must be an array')
  return value.map((t: unknown) => {
    const { text, status } = isRecord(t) ? t : {}
    if (typeof text !== 'string' || !STATUSES.has(status)) {
      throw new Error('Each todo needs text and a status of pending, active or done')
    }
    return { text, status: status as Todo['status'] }
  })
}

function parseTurn(value: unknown): { system: string; tools: string[] } {
  const { system, tools } = isRecord(value) ? value : {}
  return { system: str(system), tools: Array.isArray(tools) ? tools.map(String) : [] }
}

function parseCall(value: unknown): ToolCall {
  const { id, name, args } = isRecord(value) ? value : {}
  return { id: str(id) || newId(), name: str(name), args: str(args) }
}

type Handlers = Record<string, (...args: unknown[]) => unknown>

const toolHandlers = (tool: ToolContext): Handlers => ({
  output: (chunk) => tool.output(String(chunk)),
  todos: (items) => tool.todos(parseTodos(items)),
  plan: (markdown) => tool.plan(String(markdown)),
  'tools.call': (name, args) => tool.tools.call(String(name), isRecord(args) ? args : {}),
})

const runHandlers = (run: RunContext): Handlers => ({
  permission: () => run.permission(),
  messages: (): Promise<ChatMessage[]> => run.messages(),
  readFile: (path) => run.readFile(String(path)),
  listDir: (path, depth) => run.listDir(String(path), Number(depth) || 1),
  skills: () => run.skills(),
  write: (text) => run.write(String(text)),
  'model.turn': (request) => run.model.turn(parseTurn(request)),
  'tools.list': () => run.tools.list(),
  'tools.call': (call) => run.tools.call(parseCall(call)),
  finish: (status) => run.finish(status === 'plan_ready' ? status : 'done'),
})

const commandHandlers = (command: CommandContext): Handlers => ({
  notify: (message) => command.notify(String(message).slice(0, MAX_NOTIFY_CHARS)),
  copy: (text) => command.copy(String(text)),
  newChat: (mode) => command.newChat(String(mode)),
})

interface Call {
  kind: Kind
  name: string
  effect?: Effect
  input?: unknown
  context?: unknown
}

interface Pending {
  kind: Kind
  effect: Effect | undefined
  handlers: Handlers
  requests: Set<Promise<unknown>>
  resolve(value: string): void
  reject(error: Error): void
}

export function workerPlugin(
  manifest: PluginManifest,
  code: string,
  spawn = spawnWorker,
): HostPlugin {
  let worker: WorkerLike | null = null
  let api: ApiCall | null = null
  let lifetime = new AbortController()
  const calls = new Map<string, Pending>()

  function stop(reason: string) {
    lifetime.abort(new Error(reason))
    worker?.terminate()
    worker = null
    for (const c of calls.values()) c.reject(new Error(reason))
    calls.clear()
  }

  function limited(method: ApiMethod) {
    const effect = RUN_LIMITS.get(method)
    const inRun = [...calls.values()].filter((c) => c.kind === 'mode' || c.kind === 'tool')
    return effect !== undefined && inRun.some((c) => c.effect !== effect)
  }

  function callApi(method: string, args: unknown[]): Promise<unknown> {
    if (!api || !isApiMethod(method)) throw new Error(`Unknown method: ${method}`)
    if (limited(method)) {
      throw new Error(`${method} is not available during a run. Use tools.call instead.`)
    }
    return api(method, args, lifetime.signal)
  }

  async function callHandler(callId: string, method: string, args: unknown[]): Promise<unknown> {
    const c = calls.get(callId)
    if (!c) throw new Error('This call has ended')
    const handler = Object.hasOwn(c.handlers, method) ? c.handlers[method] : undefined
    if (!handler) throw new Error(`Unknown method: ${method}`)
    const request = (async () => handler(...args))()
    c.requests.add(request)
    try {
      return await request
    } finally {
      c.requests.delete(request)
    }
  }

  async function respond(data: Record<string, unknown>) {
    const caller = worker
    const { id, call: callId } = data
    const method = String(data['method'])
    const args = Array.isArray(data['args']) ? data['args'] : []
    let reply: { ok: true; value: unknown } | { ok: false; error: string }
    try {
      const value = await (typeof callId === 'string'
        ? callHandler(callId, method, args)
        : callApi(method, args))
      // Store data is reactive, and proxies cannot be posted.
      reply = { ok: true, value: JSON.parse(JSON.stringify(value ?? null)) as unknown }
    } catch (e) {
      reply = { ok: false, error: errorText(e) }
    }
    if (worker === caller) caller?.send({ type: 'response', id, ...reply })
  }

  function receive(data: unknown, started: (m: Record<string, unknown>) => void) {
    if (!isRecord(data)) return
    if (data['type'] === 'ready' || data['type'] === 'failed') started(data)
    if (data['type'] === 'request') void respond(data)
    if (data['type'] !== 'result') return
    const id = String(data['id'])
    const c = calls.get(id)
    calls.delete(id)
    if (data['ok'] === true) c?.resolve(str(data['value']))
    else c?.reject(new Error(str(data['error'], 'Plugin error')))
  }

  function call(message: Call, handlers: Handlers, signal: AbortSignal): Promise<string> {
    const w = worker
    if (!w) return Promise.reject(new Error(`${manifest.name} is not running`))
    const id = newId()
    return new Promise((resolve, reject) => {
      const requests = new Set<Promise<unknown>>()
      const abort = () => {
        calls.delete(id)
        w.send({ type: 'abort', id })
        // Tool calls record how they ended, so a stopped run is over only after they settle.
        void Promise.allSettled(requests).then(() => reject(signal.reason as Error))
      }
      if (signal.aborted) {
        abort()
        return
      }
      signal.addEventListener('abort', abort, { once: true })
      const done = () => signal.removeEventListener('abort', abort)
      calls.set(id, {
        kind: message.kind,
        effect: message.effect,
        handlers,
        requests,
        resolve: (v) => (done(), resolve(v)),
        reject: (e) => (done(), reject(e)),
      })
      w.send({ type: 'call', id, ...message, methods: Object.keys(handlers) })
    })
  }

  function registerTool(ctx: Contributions, raw: Record<string, unknown>) {
    const name = String(raw['name'])
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(name)) throw new Error(`Invalid tool name: ${name}`)
    const effect = (raw['effect'] ?? 'none') as Effect
    if (!EFFECTS.has(effect)) throw new Error(`Tool ${name} has an unknown effect`)
    ctx.tools.register({
      name,
      description: str(raw['description']).slice(0, 2000),
      effect,
      parameters: parseSchema(raw['parameters'], name),
      run: (input, tool) =>
        call(
          {
            kind: 'tool',
            name,
            effect,
            input,
            context: { root: tool.root, folders: tool.folders },
          },
          toolHandlers(tool),
          tool.signal,
        ),
    })
  }

  function registerView(ctx: Contributions, id: string, raw: Record<string, unknown>) {
    const title = str(raw['title']).slice(0, 80)
    if (!title.trim()) throw new Error(`View ${id} needs a title`)
    ctx.views.register({
      id,
      title,
      html: str(raw['html']),
      onMessage: async (input, view) => {
        await call(
          { kind: 'view', name: id, input },
          { post: (message) => view.post(message) },
          AbortSignal.timeout(INTERACTION_TIMEOUT),
        )
      },
    })
  }

  function registerCommand(ctx: Contributions, id: string, raw: Record<string, unknown>) {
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
      run: async (command) => {
        const { chat, message } = command
        await call(
          { kind: 'command', name: id, context: { chat, message } },
          commandHandlers(command),
          AbortSignal.timeout(INTERACTION_TIMEOUT),
        )
      },
    })
  }

  function registerMode(ctx: Contributions, id: string) {
    ctx.modes.register({
      id,
      run: async (run) => {
        const { root, folders, temporary, scratchpad, signal } = run
        const context = { root, folders, temporary, scratchpad }
        await call({ kind: 'mode', name: id, context }, runHandlers(run), signal)
      },
    })
  }

  function register(ctx: Contributions, raw: unknown) {
    if (!isRecord(raw)) throw new Error('Invalid registration')
    const kind = raw['kind'] as Kind
    if (kind === 'tool') {
      registerTool(ctx, raw)
      return
    }
    const id = String(raw['id'])
    if (!/^[a-zA-Z0-9-]{1,64}$/.test(id)) throw new Error(`Invalid ${kind} id: ${id}`)
    if (kind === 'mode') registerMode(ctx, id)
    else if (kind === 'view') registerView(ctx, id, raw)
    else registerCommand(ctx, id, raw)
  }

  function registerLate(ctx: Contributions, raw: unknown) {
    try {
      register(ctx, raw)
    } catch (e) {
      console.error(`${manifest.name} could not add a tool`, e)
    }
  }

  return {
    manifest,
    async activate(ctx) {
      stop('Plugin restarted')
      lifetime = new AbortController()
      api = ctx.api
      const w = spawn(workerSource(code))
      worker = w
      const ready = await new Promise<Record<string, unknown>>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Plugin did not start')), START_TIMEOUT)
        w.listen(
          (data) => {
            if (worker !== w) return
            if (isRecord(data) && data['type'] === 'register') {
              registerLate(ctx, data['registration'])
              return
            }
            receive(data, (m) => {
              clearTimeout(timer)
              resolve(m)
            })
          },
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
