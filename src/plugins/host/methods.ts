import type { Effect, PluginContext, PluginManifest, PluginPermission } from '@plugins/sdk'

import type { Skill } from './skills'

export type Contributions = Pick<PluginContext, 'modes' | 'tools' | 'commands' | 'views'>
type Api = Omit<PluginContext, keyof Contributions>

export type ApiMethod = {
  [Area in keyof Api]: `${Area}.${keyof Api[Area] & string}`
}[keyof Api]

export type ApiFunction<M extends ApiMethod> =
  M extends `${infer Area extends keyof Api}.${infer Name}`
    ? Name extends keyof Api[Area]
      ? Api[Area][Name]
      : never
    : never

export const API_PERMISSIONS: Record<ApiMethod, PluginPermission | null> = {
  'chats.list': 'chats:read',
  'chats.get': 'chats:read',
  'chats.create': 'chats:write',
  'chats.send': 'chats:write',
  'chats.update': 'chats:write',
  'chats.stop': 'chats:write',
  'chats.remove': 'chats:write',
  'models.list': 'model',
  'models.complete': 'model',
  'library.list': 'library:read',
  'library.save': 'library:write',
  'library.remove': 'library:write',
  'files.pickFolder': 'workspace:read',
  'files.read': 'workspace:read',
  'files.write': 'workspace:write',
  'files.list': 'workspace:read',
  'files.glob': 'workspace:read',
  'files.grep': 'workspace:read',
  'process.run': 'process:exec',
  'process.start': 'process:exec',
  'process.write': 'process:exec',
  'process.read': 'process:exec',
  'process.stop': 'process:exec',
  'web.fetch': 'web',
  'web.search': 'web',
  'storage.get': null,
  'storage.set': null,
  'storage.remove': null,
  'storage.keys': null,
  'settings.get': null,
  'ui.notify': null,
  'ui.copy': null,
  'ui.openChat': null,
  'ui.openView': null,
}

export const isApiMethod = (name: string): name is ApiMethod => Object.hasOwn(API_PERMISSIONS, name)

/**
 * Refused while the plugin is part of a run, where `tools.call` applies the permission mode. Tools
 * with the given effect can still use them, as the chat has already allowed the call.
 */
export const RUN_LIMITS: ReadonlyMap<ApiMethod, Effect | null> = new Map<ApiMethod, Effect | null>([
  ['files.write', null],
  ['process.run', null],
  ['process.start', null],
  ['process.write', 'network'],
  ['web.fetch', 'network'],
  ['web.search', null],
])

export type ApiCall = (method: ApiMethod, args: unknown[], signal: AbortSignal) => Promise<unknown>

export interface HostPlugin {
  manifest: PluginManifest
  skills?: Skill[]
  activate(context: Contributions & { api: ApiCall }): void | Promise<void>
  deactivate?(): void
}
