import type { PluginPermission } from '@plugins/sdk'
import { invoke } from '@tauri-apps/api/core'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test'

import { execute, getSetting } from '@/lib/db'
import { pickFolder } from '@/lib/files'
import { completeChat, streamChat } from '@/lib/openai'
import { unsetOptions } from '@/lib/types'
import { useChats } from '@/stores/chats'
import { useProjects } from '@/stores/projects'
import { useSettings } from '@/stores/settings'

import { createApi } from './api'
import { API_PERMISSIONS, type ApiMethod } from './methods'
import { pluginData, pluginFiles } from './testData'

vi.mock('@/lib/db', () => ({
  execute: vi.fn(async () => {}),
  select: vi.fn(async () => []),
  getSetting: vi.fn(async (_key: string, fallback: unknown) => fallback),
  setSetting: vi.fn(async () => {}),
}))
vi.mock('@/lib/secrets', () => ({ getSecret: vi.fn(async () => 'secret-key') }))
vi.mock('@/lib/files', () => ({ pickFolder: vi.fn(async () => '/picked') }))
vi.mock('@/lib/openai', () => ({
  streamChat: vi.fn(async (_ep, _body, _signal, onEvent: (e: object) => void) => {
    onEvent({ type: 'content', text: 'Hello back' })
    return { toolCalls: [], finishReason: 'stop', usage: null }
  }),
  completeChat: vi.fn(async () => 'Completed'),
}))
vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(async (cmd: string, args: object) => {
    if (cmd === 'ws_read') return { path: 'a.txt', content: 'one', mtime: 7 }
    if (cmd === 'proc_run') return { code: 0, timedOut: false }
    return pluginData(cmd, args) ?? null
  }),
  Channel: vi.fn(),
}))

const ALL = [...new Set(Object.values(API_PERMISSIONS))].filter((p) => p !== null)

function pluginApi(permissions: PluginPermission[] = ALL) {
  const chats = useChats()
  const navigate = vi.fn()
  const api = createApi(
    {
      id: 'test.api',
      name: 'Test',
      description: '',
      publisher: 'Test',
      version: '1.0.0',
      host: '^1.1.0',
      permissions,
      main: 'main.js',
      contributes: { modes: [], settings: [] },
    },
    { setting: (key) => (key === 'tone' ? 'calm' : undefined), createChat: chats.create, navigate },
  )
  const { signal } = new AbortController()
  const call = (method: ApiMethod, ...args: unknown[]) => api(method, args, signal)
  return { call, chats, navigate }
}

describe('plugin API', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.mocked(invoke).mockClear()
    useSettings().providers = [
      {
        id: 'p',
        name: 'P',
        baseUrl: 'http://private.example',
        headers: { 'X-Key': 'hidden' },
        models: ['m1', 'm2'],
        contextLimits: {},
        modelId: null,
        defaults: unsetOptions(),
      },
    ]
  })

  it('refuses every method whose permission was not granted', async () => {
    const { call } = pluginApi([])
    for (const [method, needed] of Object.entries(API_PERMISSIONS)) {
      if (needed) await expect(call(method as ApiMethod), method).rejects.toThrow(needed)
    }
    await expect(call('settings.get', 'tone')).resolves.toBe('calm')
    await expect(call('settings.get', 'missing')).rejects.toThrow('Unknown setting')
  })

  it('creates, sends to, changes and removes chats', async () => {
    const { call, chats, navigate } = pluginApi()
    const id = await call('chats.create', { title: 'Trip' })
    await expect(call('chats.send', id, 'hi')).resolves.toBe('Hello back')
    expect(streamChat).toHaveBeenCalledOnce()
    await expect(call('chats.get', id)).resolves.toMatchObject({
      title: 'Trip',
      messages: [{ content: 'hi' }, { content: 'Hello back' }],
    })
    await call('chats.update', id, { pinned: true, mode: 'agent' })
    await expect(call('chats.update', id, { pinned: 'yes' })).rejects.toThrow('true or false')
    await expect(call('chats.list')).resolves.toMatchObject([{ id, pinned: true, mode: 'chat' }])
    await call('ui.openChat', id)
    expect(navigate).toHaveBeenCalledWith(`/c/${String(id)}`)
    await call('chats.remove', id)
    expect(chats.conversations).toEqual([])
  })

  it('never shows private chats', async () => {
    const { call, chats } = pluginApi()
    const c = chats.create({ private: true })
    await expect(call('chats.list')).resolves.toEqual([])
    await expect(call('chats.get', c.id)).resolves.toBeNull()
    await expect(call('chats.send', c.id, 'hi')).rejects.toThrow('Chat not found')
  })

  it('lists and uses models without exposing addresses or keys', async () => {
    const { call } = pluginApi()
    await expect(call('models.list')).resolves.toEqual([
      { providerId: 'p', provider: 'P', models: ['m1', 'm2'] },
    ])
    const messages = [{ role: 'user', content: 'hi', extra: 1 }]
    await expect(call('models.complete', { messages, maxTokens: 5 })).resolves.toBe('Completed')
    expect(vi.mocked(completeChat).mock.lastCall?.[1]).toEqual({
      model: 'm1',
      messages: [{ role: 'user', content: 'hi' }],
      max_tokens: 5,
    })
    const tool = [{ role: 'tool', content: 'x' }]
    await expect(call('models.complete', { messages: tool })).rejects.toThrow('Unknown role: tool')
  })

  it('reaches only folders the user picked or uses in a chat', async () => {
    const { call, chats } = pluginApi()
    await expect(call('files.read', '/picked', 'a.txt')).rejects.toThrow('Choose this folder')
    await expect(call('process.run', '/picked', 'ls')).rejects.toThrow('Choose this folder')
    expect(invoke).not.toHaveBeenCalled()

    await expect(call('files.pickFolder')).resolves.toBe('/picked')
    expect(pickFolder).toHaveBeenCalled()
    await expect(call('files.read', '/picked', 'a.txt')).resolves.toBe('one')
    await call('files.write', '/picked', 'a.txt', 'two')
    expect(invoke).toHaveBeenLastCalledWith('ws_write', {
      root: '/picked',
      path: 'a.txt',
      content: 'two',
      expectedMtime: 7,
    })
    await expect(call('process.run', '/picked', 'ls')).resolves.toEqual({
      code: 0,
      timedOut: false,
      output: '',
    })

    const c = chats.create({ mode: 'agent' })
    c.agent = { mode: 'agent', root: '/chat', permission: 'manual' }
    await expect(call('files.read', '/chat', 'a.txt')).resolves.toBe('one')
  })

  it('runs unattended agent chats only with permission for what they can do', async () => {
    const limited = pluginApi(['chats:write', 'chats:read'])
    const id = await limited.call('chats.create', { mode: 'agent' })
    const c = limited.chats.byId(String(id))
    expect(c?.agent?.permission).toBe('manual')
    if (c?.agent) c.agent.permission = 'auto'
    await expect(limited.call('chats.send', id, 'hi')).rejects.toThrow('workspace:write')
    await expect(
      pluginApi(['chats:write', 'workspace:write']).call('chats.send', id, 'hi'),
    ).rejects.toThrow('process:exec')
  })

  it('adds and changes library items without losing their other fields', async () => {
    const { call } = pluginApi()
    const projects = useProjects()
    projects.projects = [
      { id: 'x', name: 'Old', instructions: 'Keep', workspaceId: 'w', folders: ['/a'] },
    ]
    const patch = { id: 'x', name: 'New', workspaceId: 'evil', folders: ['/evil'] }
    await call('library.save', 'projects', patch)
    expect(projects.projects).toEqual([
      { id: 'x', name: 'New', instructions: 'Keep', workspaceId: 'w', folders: ['/a'] },
    ])
    await call('library.save', 'prompts', { command: '/Fix This', content: 'Fix it' })
    await expect(call('library.list', 'prompts')).resolves.toMatchObject([
      { command: 'fix-this', content: 'Fix it' },
    ])
    await call('library.save', 'characters', { card: { name: 'Ada', description: 'x' } })
    await expect(call('library.list', 'characters')).resolves.toMatchObject([
      { card: { data: { name: 'Ada' } } },
    ])
    await expect(call('library.save', 'personas', { description: 'x' })).rejects.toThrow('name')
    await expect(call('library.save', 'projects', { id: 'nope' })).rejects.toThrow('Nothing has')
    await expect(call('library.list', 'constructor')).rejects.toThrow('Unknown library')
    await call('library.remove', 'projects', 'x')
    expect(projects.projects).toEqual([])
  })

  it("keeps each plugin's storage in its own file", async () => {
    const { call } = pluginApi()
    await Promise.all([call('storage.set', 'a', { n: 1 }), call('storage.set', 'b', 2)])
    await expect(call('storage.get', 'a')).resolves.toEqual({ n: 1 })
    await call('storage.remove', 'a')
    await expect(call('storage.keys')).resolves.toEqual(['b'])
    expect(JSON.parse(pluginFiles.get('test.api/storage.json') ?? '')).toEqual({ b: 2 })
    await expect(call('storage.set', 'big', 'x'.repeat(5_000_001))).rejects.toThrow('full')
    await expect(call('storage.get', 'big')).resolves.toBeNull()
  })

  it('moves storage that is still in the database to the file', async () => {
    pluginFiles.set('test.api/storage.json', '{"a":1}')
    vi.mocked(getSetting).mockResolvedValueOnce({ a: 2 })
    const { call } = pluginApi()
    await expect(call('storage.get', 'a')).resolves.toBe(2)
    expect(JSON.parse(pluginFiles.get('test.api/storage.json') ?? '')).toEqual({ a: 2 })
    expect(execute).toHaveBeenLastCalledWith('DELETE FROM settings WHERE key = $1', [
      'plugin:test.api',
    ])
  })
})
