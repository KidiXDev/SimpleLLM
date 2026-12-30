import { invoke } from '@tauri-apps/api/core'

import type { Message } from '@/lib/types'

import { isRecord } from './manifest'

type Json = Record<string, unknown>

const queues = new Map<string, Promise<unknown>>()

/** Runs the reads and writes of one file one after the other. */
function inOrder<T>(path: string, job: () => Promise<T>): Promise<T> {
  const next = (queues.get(path) ?? Promise.resolve()).then(job, job)
  queues.set(path, next)
  return next
}

const read = (path: string) => invoke<string | null>('plugin_data_read', { path })
const write = (path: string, content: string) =>
  invoke<void>('plugin_data_write', { path, content })

export const deleteData = (path: string) =>
  inOrder(path, () => invoke<void>('plugin_data_delete', { path }))

export const configFile = (pluginId: string) => `${pluginId}/config.json`
export const storageFile = (pluginId: string) => `${pluginId}/storage.json`
/** Where storage was in the settings table, and still is in backups. */
export const storageKey = (pluginId: string) => `plugin:${pluginId}`

async function parse(path: string): Promise<Json> {
  const text = await read(path)
  if (!text) return {}
  try {
    const values: unknown = JSON.parse(text.replace(/^\uFEFF/, ''))
    if (isRecord(values)) return values
  } catch (e) {
    throw new Error(`${path} is not valid JSON`, { cause: e })
  }
  throw new Error(`${path} is not a JSON object`)
}

export const readJson = (path: string) => inOrder(path, () => parse(path))

/** Changes a file the user may have edited since it was last read, and returns what it holds. */
export const updateJson = (path: string, edit: (values: Json) => Json) =>
  inOrder(path, async () => {
    const values = edit(await parse(path))
    await write(path, `${JSON.stringify(values, null, 2)}\n`)
    return values
  })

const chatId = (path: string) => path.replace(/^.*\/(.*)\.jsonl$/, '$1')

/** IDs of the plugin chats with a message containing `query`. */
export const searchSessions = async (query: string) =>
  (await invoke<string[] | null>('session_search', { query })) ?? []

/** Messages of plugin chats, one per line in `<plugin id>/sessions/<chat id>.jsonl`. */
export function createSessions() {
  let known: Promise<Map<string, string>> | undefined

  /** A session stays where it is, also when the chat's mode changes or its plugin is removed. */
  async function paths() {
    known ??= invoke<string[] | null>('session_list').then(
      (found) => new Map((found ?? []).map((path) => [chatId(path), path])),
    )
    try {
      return await known
    } catch (e) {
      known = undefined
      throw e
    }
  }

  async function load(id: string): Promise<Message[]> {
    const path = (await paths()).get(id)
    const text = path && (await inOrder(path, () => read(path)))
    if (!text) return []
    try {
      return text
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line) as Message)
    } catch (e) {
      throw new Error(`${path} is not a valid session`, { cause: e })
    }
  }

  // shortcut: writes the whole session each time, append to it when sessions reach tens of MB
  async function save(pluginId: string, id: string, messages: Message[]) {
    const content = messages.map((m) => `${JSON.stringify(m)}\n`).join('')
    const all = await paths()
    const path = all.get(id) ?? `${pluginId}/sessions/${id}.jsonl`
    all.set(id, path)
    await inOrder(path, () => write(path, content))
  }

  async function remove(id: string) {
    const all = await paths()
    const path = all.get(id)
    if (!path) return
    all.delete(id)
    await deleteData(path)
  }

  const ids = async () => [...(await paths()).keys()]

  return { load, save, remove, ids }
}
