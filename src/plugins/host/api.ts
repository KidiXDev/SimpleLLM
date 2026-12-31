import type {
  ChatInfo,
  LibraryItems,
  LibraryKind,
  PluginManifest,
  PluginPermission,
  SettingValue,
} from '@plugins/sdk'
import { toast } from 'vue-sonner'

import { normalizeCard } from '@/lib/cards/card'
import { execute, getSetting } from '@/lib/db'
import { pickFolder } from '@/lib/files'
import { completeChat } from '@/lib/openai'
import { searchWeb } from '@/lib/tools'
import {
  activeVariant,
  chatMessage,
  newId,
  toCommand,
  type Conversation,
  type Message,
} from '@/lib/types'
import { fetchText } from '@/lib/web'
import { getCharacterAvatar, useCharacters } from '@/stores/characters'
import { useChats } from '@/stores/chats'
import { useProjects } from '@/stores/projects'
import { useSettings } from '@/stores/settings'

import { readJson, storageFile, storageKey, updateJson } from './data'
import { isRecord, PERMISSION_LABELS } from './manifest'
import { API_PERMISSIONS, type ApiCall, type ApiFunction, type ApiMethod } from './methods'
import { createPrograms } from './programs'
import { globFiles, grepFiles, listFiles, readText, runCommand, writeText } from './tools'

const MAX_NOTIFY_CHARS = 300
const MAX_STORAGE_CHARS = 5_000_000
const DEFAULT_COMMAND_TIMEOUT = 120
const MAX_COMMAND_TIMEOUT = 3600
const UNATTENDED = ['workspace:write', 'process:exec'] as const
const ROLES = ['system', 'user', 'assistant'] as const

export interface ApiHost {
  setting(key: string): SettingValue | undefined
  createChat(options: Parameters<ReturnType<typeof useChats>['create']>[0]): Conversation
  navigate(path: string): unknown
}

type Handler<F> = F extends (...args: never[]) => Promise<infer R>
  ? (signal: AbortSignal, ...args: unknown[]) => R | Promise<R>
  : never

type Handlers = { [M in ApiMethod]: Handler<ApiFunction<M>> }

function text(value: unknown, name: string): string {
  if (typeof value !== 'string') throw new Error(`${name} must be text`)
  return value
}

function required(value: unknown, name: string): string {
  const given = text(value, name)
  if (!given.trim()) throw new Error(`${name} is empty`)
  return given
}

function flag(value: unknown, name: string): boolean {
  if (typeof value !== 'boolean') throw new Error(`${name} must be true or false`)
  return value
}

const optionalText = (value: unknown, name: string) =>
  value === undefined || value === null ? undefined : text(value, name)

const record = (value: unknown) => (isRecord(value) ? value : {})

const textEntries = (value: unknown) =>
  Object.entries(record(value)).map(([k, v]): [string, string] => [k, text(v, k)])

const number = (value: unknown, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback

function patched<T extends { id: string }>(
  items: T[],
  blank: Omit<T, 'id'>,
  fields: (keyof T & string)[],
  raw: Record<string, unknown>,
): T {
  const id = optionalText(raw['id'], 'id')
  const existing = items.find((item) => item.id === id)
  if (id && !existing) throw new Error(`Nothing has the id ${id}`)
  const changes = fields.filter((f) => raw[f] !== undefined).map((f) => [f, text(raw[f], f)])
  const item = { ...blank, id: newId(), ...existing, ...Object.fromEntries(changes) } as T
  const [name] = fields
  if (name) required(item[name], name)
  return item
}

async function saved<T extends { id: string }>(item: T, save: (item: T) => Promise<unknown>) {
  await save(item)
  return item
}

function useLibrary() {
  const settings = useSettings()
  const projects = useProjects()
  const characters = useCharacters()
  const chats = useChats()

  interface Shelf<T> {
    list(): T[]
    save(raw: Record<string, unknown>): Promise<{ id: string }>
    remove(id: string): Promise<void>
  }

  const shelves: { [K in LibraryKind]: Shelf<LibraryItems[K]> } = {
    prompts: {
      list: () => settings.prompts,
      save: (raw) => {
        const blank = { command: '', content: '' }
        const prompt = patched(settings.prompts, blank, ['command', 'content'], raw)
        return saved({ ...prompt, command: toCommand(prompt.command) }, settings.savePrompt)
      },
      remove: settings.removePrompt,
    },
    personas: {
      list: () => settings.personas,
      save: (raw) => {
        const blank = { name: '', description: '' }
        const persona = patched(settings.personas, blank, ['name', 'description'], raw)
        return saved(persona, settings.savePersona)
      },
      remove: settings.removePersona,
    },
    projects: {
      list: () => projects.projects,
      save: (raw) => {
        const blank = { name: '', instructions: '', workspaceId: null, folders: [] }
        const project = patched(projects.projects, blank, ['name', 'instructions'], raw)
        return saved(project, projects.save)
      },
      remove: chats.removeProject,
    },
    workspaces: {
      list: () => settings.workspaces,
      save: (raw) => {
        const blank = {
          name: '',
          systemPrompt: '',
          providerId: null,
          model: null,
          params: {},
          webSearch: false,
          vision: false,
        }
        const workspace = patched(settings.workspaces, blank, ['name', 'systemPrompt'], raw)
        return saved(workspace, settings.saveWorkspace)
      },
      remove: settings.removeWorkspace,
    },
    characters: {
      list: () => characters.characters,
      save: async (raw) => {
        const given = optionalText(raw['id'], 'id')
        if (given && !characters.byId(given)) throw new Error(`Nothing has the id ${given}`)
        const id = given ?? newId()
        const card = normalizeCard(raw['card'])
        return characters.save({ id, card, avatar: await getCharacterAvatar(id) })
      },
      remove: chats.removeCharacter,
    },
  }
  return (kind: unknown) => {
    if (typeof kind !== 'string' || !Object.hasOwn(shelves, kind)) {
      throw new Error(`Unknown library: ${String(kind)}`)
    }
    return shelves[kind as LibraryKind]
  }
}

function projectId(value: unknown): string | undefined {
  const id = optionalText(value, 'projectId')
  if (id && !useProjects().byId(id)) throw new Error('Project not found')
  return id
}

const chatFolders = (c: Conversation) => (c.agent ? useProjects().foldersOf(c) : [])

function info(c: Conversation): ChatInfo {
  const folders = chatFolders(c)
  return {
    id: c.id,
    title: c.title,
    mode: c.agent?.mode ?? c.mode,
    folder: folders[0] ?? null,
    folders,
    projectId: c.projectId,
    pinned: c.pinned,
    archived: c.archived,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
  }
}

/** Storage from before it had a file, or from a restored backup, is still in the database. */
async function loadStorage(pluginId: string) {
  const file = storageFile(pluginId)
  const key = storageKey(pluginId)
  const old = await getSetting<Record<string, unknown> | null>(key, null)
  if (!old) return readJson(file)
  await updateJson(file, () => old)
  await execute('DELETE FROM settings WHERE key = $1', [key])
  return old
}

function createStorage(pluginId: string) {
  let loaded: Promise<Map<string, unknown>> | undefined
  const data = () =>
    (loaded ??= loadStorage(pluginId).then((values) => new Map(Object.entries(values))))

  async function change(edit: (next: Map<string, unknown>) => void) {
    const current = await data()
    const next = new Map(current)
    edit(next)
    const values = Object.fromEntries(next)
    if (JSON.stringify(values).length > MAX_STORAGE_CHARS) throw new Error('Plugin storage is full')
    edit(current)
    await updateJson(storageFile(pluginId), () => values)
  }
  return { data, change }
}

export function createApi(manifest: PluginManifest, host: ApiHost): ApiCall {
  const chats = useChats()
  const settings = useSettings()
  const library = useLibrary()
  const storage = createStorage(manifest.id)
  const programs = createPrograms()
  const picked = new Set<string>()

  function requirePermission(action: string, needed: PluginPermission) {
    if (manifest.permissions.includes(needed)) return
    throw new Error(`${action} needs the ${needed} permission (${PERMISSION_LABELS[needed]})`)
  }

  const visible = () => chats.conversations.filter((c) => !c.private)

  function chat(id: unknown): Conversation {
    const c = visible().find((v) => v.id === id)
    if (!c) throw new Error('Chat not found')
    return c
  }

  function folder(value: unknown): string {
    const root = required(value, 'The folder')
    if (!picked.has(root) && !visible().some((c) => chatFolders(c).includes(root))) {
      throw new Error('Choose this folder with files.pickFolder first')
    }
    return root
  }

  const handlers: Handlers = {
    'chats.list': () => visible().map(info),
    'chats.get': async (_signal, id) => {
      const c = visible().find((v) => v.id === id)
      return c ? chatSnapshot(c, await chats.loadMessages(c.id)) : null
    },
    'chats.create': async (_signal, raw) => {
      const options = record(raw)
      const mode = optionalText(options['mode'], 'mode')
      const root = options['folder'] === undefined ? '' : folder(options['folder'])
      const c = host.createChat({
        mode,
        characterId: optionalText(options['characterId'], 'characterId'),
        workspaceId: optionalText(options['workspaceId'], 'workspaceId') ?? null,
        projectId: projectId(options['projectId']) ?? null,
      })
      c.title = optionalText(options['title'], 'title')?.trim() || c.title
      if (c.agent) Object.assign(c.agent, { root, permission: 'manual' })
      return c.id
    },
    'chats.send': async (_signal, id, message) => {
      const c = chat(id)
      const content = required(message, 'The message')
      if (chats.isRunning(c.id)) throw new Error('This chat is still replying')
      if (c.agent?.permission === 'auto') {
        for (const needed of UNATTENDED) requirePermission('chats.send to a chat in Auto', needed)
      }
      await chats.send(c, content)
      const reply = chats.messages[c.id]?.at(-1)
      const variant = reply && activeVariant(reply)
      if (variant?.error) throw new Error(variant.error)
      return variant?.content ?? ''
    },
    'chats.update': (_signal, id, raw) => {
      const c = chat(id)
      const patch = record(raw)
      const { title, systemPrompt, pinned, archived, webSearch } = patch
      return chats.update(c, {
        ...(title !== undefined && { title: required(title, 'title') }),
        ...(systemPrompt !== undefined && { systemPrompt: text(systemPrompt, 'systemPrompt') }),
        ...(pinned !== undefined && { pinned: flag(pinned, 'pinned') }),
        ...(archived !== undefined && { archived: flag(archived, 'archived') }),
        ...(webSearch !== undefined && { webSearch: flag(webSearch, 'webSearch') }),
        ...('projectId' in patch && { projectId: projectId(patch['projectId']) ?? null }),
      })
    },
    'chats.stop': (_signal, id) => chats.stop(chat(id).id),
    'chats.remove': (_signal, id) => chats.remove(chat(id).id),

    'models.list': () =>
      settings.providers.map((p) => ({ providerId: p.id, provider: p.name, models: p.models })),
    'models.complete': async (signal, raw) => {
      const request = record(raw)
      const providerId = optionalText(request['providerId'], 'providerId')
      const provider = providerId ? settings.providerById(providerId) : settings.defaultProvider
      if (!provider) throw new Error('No provider selected')
      const fallback = providerId ? (provider.modelId ?? provider.models[0]) : settings.defaultModel
      const model = optionalText(request['model'], 'model') ?? fallback
      if (!model) throw new Error('No model selected')
      if (!Array.isArray(request['messages'])) throw new Error('messages must be a list')
      const messages = request['messages'].map((m: unknown) => {
        const { role, content } = record(m)
        const known = ROLES.find((r) => r === role)
        if (!known) throw new Error(`Unknown role: ${String(role)}`)
        return { role: known, content: text(content, 'content') }
      })
      const { temperature, maxTokens } = request
      return completeChat(
        await settings.endpoint(provider.id),
        {
          model,
          messages,
          ...(typeof temperature === 'number' && { temperature }),
          ...(typeof maxTokens === 'number' && { max_tokens: maxTokens }),
        },
        signal,
      )
    },

    'library.list': (_signal, kind) => library(kind).list(),
    'library.save': async (_signal, kind, item) => (await library(kind).save(record(item))).id,
    'library.remove': (_signal, kind, id) => library(kind).remove(required(id, 'id')),

    'files.pickFolder': async () => {
      const root = await pickFolder()
      if (root) picked.add(root)
      return root
    },
    'files.read': async (_signal, root, path) =>
      (await readText(folder(root), required(path, 'path'))).content,
    'files.write': async (_signal, root, path, content) => {
      const target = [folder(root), required(path, 'path')] as const
      const mtime = await readText(...target).then(
        (f) => f.mtime,
        () => 0,
      )
      await writeText(...target, text(content, 'content'), mtime)
    },
    'files.list': (_signal, root, path, depth) =>
      listFiles(folder(root), optionalText(path, 'path') || '.', number(depth, 1)),
    'files.glob': (_signal, root, pattern) => globFiles(folder(root), required(pattern, 'pattern')),
    'files.grep': (_signal, root, pattern, glob) =>
      grepFiles(folder(root), required(pattern, 'pattern'), optionalText(glob, 'glob') ?? ''),

    'process.run': (signal, root, command, options) =>
      runCommand({
        id: newId(),
        root: folder(root),
        command: required(command, 'command'),
        timeout: Math.min(
          Math.max(1, Math.round(number(record(options)['timeout'], DEFAULT_COMMAND_TIMEOUT))),
          MAX_COMMAND_TIMEOUT,
        ),
        signal,
      }),
    'process.start': (signal, command, raw) => {
      const { args = [], env } = record(raw)
      if (!Array.isArray(args)) throw new Error('args must be a list')
      const spec = {
        command: required(command, 'command'),
        args: args.map((arg: unknown) => text(arg, 'args')),
        env: Object.fromEntries(textEntries(env)),
      }
      return programs.start(spec, signal)
    },
    'process.write': (_signal, id, input) => programs.write(text(id, 'id'), text(input, 'text')),
    'process.read': (_signal, id) => programs.read(text(id, 'id')),
    'process.stop': (_signal, id) => programs.stop(text(id, 'id')),

    'web.fetch': async (signal, url, raw) => {
      const options = record(raw)
      const body = optionalText(options['body'], 'body')
      const result = await fetchText(required(url, 'url'), {
        method: optionalText(options['method'], 'method') ?? 'GET',
        headers: textEntries(options['headers']),
        signal,
        ...(body !== undefined && { body }),
      })
      const { status, headers: received } = result.response
      return { status, headers: Object.fromEntries(received.entries()), body: result.body }
    },
    'web.search': async (signal, query) => {
      const config = await settings.webSearchConfig()
      if (!config) throw new Error('Web search is not configured')
      return searchWeb(config, required(query, 'query'), signal)
    },

    'storage.get': async (_signal, key) => (await storage.data()).get(text(key, 'key')) ?? null,
    'storage.set': (_signal, key, value) => {
      const name = required(key, 'key')
      return storage.change((data) => data.set(name, value))
    },
    'storage.remove': (_signal, key) => {
      const name = text(key, 'key')
      return storage.change((data) => data.delete(name))
    },
    'storage.keys': async () => [...(await storage.data()).keys()],

    'settings.get': (_signal, key) => {
      const value = host.setting(text(key, 'key'))
      if (value === undefined) throw new Error(`Unknown setting: ${String(key)}`)
      return value
    },

    'ui.notify': (_signal, message) => {
      toast(text(message, 'message').slice(0, MAX_NOTIFY_CHARS))
    },
    'ui.copy': (_signal, value) => navigator.clipboard.writeText(text(value, 'text')),
    'ui.openChat': async (_signal, id) => {
      await host.navigate(`/c/${chat(id).id}`)
    },
    'ui.openView': async (_signal, id) => {
      await host.navigate(`/plugin/${manifest.id}/${encodeURIComponent(required(id, 'id'))}`)
    },
  }

  return async (method, args, signal) => {
    const needed = API_PERMISSIONS[method]
    if (needed) requirePermission(method, needed)
    return handlers[method](signal, ...args)
  }
}

export const chatSnapshot = (c: Conversation, messages: Message[]) => ({
  id: c.id,
  title: c.title,
  mode: c.agent?.mode ?? c.mode,
  messages: messages.map(chatMessage),
})
