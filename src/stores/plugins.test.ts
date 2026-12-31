import type { ChatSnapshot, PluginManifest } from '@plugins/sdk'
import { invoke } from '@tauri-apps/api/core'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { toast } from 'vue-sonner'

import { execute, select } from '@/lib/db'
import { pluginData, pluginFiles } from '@/plugins/host/testData'
import type * as WorkerModule from '@/plugins/host/worker'

import { useChats } from './chats'
import { usePlugins } from './plugins'

vi.mock('@/lib/db', () => ({
  execute: vi.fn(async () => {}),
  select: vi.fn(async () => []),
  getSetting: vi.fn(async (_key: string, fallback: unknown) => fallback),
  setSetting: vi.fn(async () => {}),
}))
vi.mock('vue-sonner', () => ({ toast: vi.fn() }))

const files: Record<string, string> = {}
vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(async (cmd: string, args: { root: string; path: string }) => {
    if (cmd === 'skill_files') return null
    const data = pluginData(cmd, args)
    if (data !== undefined) return data
    const content = files[`${args.root}/${args.path}`]
    if (cmd !== 'ws_read' || content === undefined) throw new Error('No such file')
    return { path: args.path, content, mtime: 1 }
  }),
}))

vi.mock('@/plugins/host/worker', async (importOriginal) => {
  const original = await importOriginal<typeof WorkerModule>()
  const { vmSpawn } = await import('@/plugins/host/testWorker')
  const workerPlugin = (manifest: PluginManifest, code: string) =>
    original.workerPlugin(manifest, code, vmSpawn)
  return { ...original, workerPlugin }
})

const helloCode = (label: string) => `exports.activate = (ctx) => ctx.commands.register({
  id: 'hello', label: '${label}', menus: ['chat'],
  run: (command) => command.notify(JSON.stringify(command.chat)),
})`

const lastNotice = () => JSON.parse(vi.mocked(toast).mock.lastCall?.[0] as string) as ChatSnapshot

function localFolder(path: string, manifest: object, label = 'Hello') {
  files[`${path}/manifest.json`] = JSON.stringify({
    id: 'local.hello',
    name: 'Hello',
    version: '1.0.0',
    host: '^1.0.0',
    permissions: ['chats:read'],
    ...manifest,
  })
  files[`${path}/main.js`] = helloCode(label)
}

const testManifest = (id: string, extra: Partial<PluginManifest> = {}): PluginManifest => ({
  id,
  name: id,
  description: '',
  publisher: 'test',
  version: '1.0.0',
  host: '^1.0.0',
  permissions: [],
  main: 'main.js',
  contributes: { modes: [], settings: [] },
  ...extra,
})

describe('plugin registry', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    for (const key of Object.keys(files)) delete files[key]
    pluginFiles.clear()
    vi.mocked(execute).mockClear()
    vi.mocked(select).mockResolvedValue([])
  })

  it('registers contributions on enable and removes them on disable', async () => {
    const plugins = usePlugins()
    expect(Object.keys(plugins.commands)).toEqual([])
    await plugins.setEnabled('simplellm.agent', true, true)
    await plugins.setEnabled('simplellm.example', true)
    expect(Object.keys(plugins.commands).toSorted()).toEqual([
      'simplellm.agent:new-chat',
      'simplellm.example:show-time',
    ])
    expect(plugins.tools['current_time']?.pluginId).toBe('simplellm.example')
    expect(plugins.menuCommands('palette').map((c) => c.label)).toContain('New agent chat')

    await plugins.setEnabled('simplellm.example', false)
    expect(Object.keys(plugins.commands)).toEqual(['simplellm.agent:new-chat'])
    expect(plugins.tools['current_time']).toBeUndefined()
    expect(plugins.tools['read_file']).toBeDefined()
  })

  it('needs approval for permissions, again when a new version asks for more', async () => {
    const plugins = usePlugins()
    await expect(plugins.setEnabled('simplellm.agent', true)).rejects.toThrow('Approve access')
    expect(plugins.status('simplellm.agent')).toBe('off')

    vi.mocked(select).mockImplementation(async (sql: string) =>
      sql.includes('plugin_state')
        ? [{ id: 'simplellm.agent', enabled: 1, settings_json: '{}', granted_json: '["model"]' }]
        : [],
    )
    await plugins.load()
    expect(plugins.status('simplellm.agent')).toBe('review')
    expect(plugins.activeModes).toEqual([])
    expect(plugins.modeInfo('agent')?.label).toBe('Agent')
    expect(plugins.missing('simplellm.agent')).toContain('process:exec')

    await plugins.setEnabled('simplellm.agent', true, true)
    expect(plugins.status('simplellm.agent')).toBe('on')
    expect(plugins.activeModes).toEqual([{ id: 'agent', label: 'Agent', folder: true }])
  })

  it('refuses plugins built for another host API or that take a name another plugin owns', async () => {
    const plugins = usePlugins()
    plugins.plugins.push(
      { manifest: testManifest('test.future', { host: '^2.0.0' }), activate() {} },
      {
        manifest: testManifest('test.clash'),
        activate(ctx) {
          ctx.commands.register({ id: 'ok', label: 'Ok', run: async () => {} })
          ctx.tools.register({
            name: 'read_file',
            description: '',
            effect: 'none',
            parameters: { type: 'object', properties: {} },
            run: async () => '',
          })
        },
      },
    )
    expect(plugins.status('test.future')).toBe('incompatible')
    await expect(plugins.setEnabled('test.future', true)).rejects.toThrow('needs a newer SimpleLLM')

    await expect(plugins.setEnabled('test.clash', true)).rejects.toThrow(
      'read_file is already registered by host',
    )
    expect(plugins.status('test.clash')).toBe('failed')
    expect(plugins.commands['test.clash:ok']).toBeUndefined()
    expect(plugins.tools['read_file']?.pluginId).toBe('host')
  })

  it('loads, reloads and removes a plugin from a folder', async () => {
    const plugins = usePlugins()
    localFolder('/dev/hello', {})
    const manifest = await plugins.addLocal('/dev/hello')
    expect(manifest).toMatchObject({ id: 'local.hello', main: 'main.js', publisher: 'Local' })
    expect(plugins.local['local.hello']).toBe('/dev/hello')
    expect(plugins.status('local.hello')).toBe('off')
    await expect(plugins.addLocal('/dev/hello')).rejects.toThrow('already installed')

    await plugins.setEnabled('local.hello', true, true)
    expect(plugins.menuCommands('chat')).toEqual([
      { key: 'local.hello:hello', id: 'hello', label: 'Hello' },
    ])

    localFolder('/dev/hello', {}, 'Hello again')
    await plugins.reloadLocal('local.hello')
    expect(plugins.menuCommands('chat')[0]?.label).toBe('Hello again')

    await plugins.removeLocal('/dev/hello')
    expect(plugins.byId('local.hello')).toBeUndefined()
    expect(plugins.menuCommands('chat')).toEqual([])
    expect(vi.mocked(invoke)).toHaveBeenCalledWith('ws_read', {
      root: '/dev/hello',
      path: 'main.js',
    })
  })

  it('offers the skills of running plugins that are not turned off', async () => {
    const plugins = usePlugins()
    const names = async () => (await plugins.skillsFor('agent', ['/work'])).map((s) => s.name)
    await expect(names()).resolves.toEqual([])
    await plugins.setEnabled('simplellm.agent', true, true)
    await expect(names()).resolves.toEqual(['commit', 'init'])
    await plugins.setSkill('simplellm.agent', 'init', false)
    await expect(names()).resolves.toEqual(['commit'])

    expect(vi.mocked(invoke)).toHaveBeenLastCalledWith('skill_files', {
      roots: ['/work'],
      home: true,
    })
    await plugins.saveSetting('simplellm.agent', 'homeSkills', false)
    await names()
    expect(vi.mocked(invoke)).toHaveBeenLastCalledWith('skill_files', {
      roots: ['/work'],
      home: false,
    })
  })

  it('keeps config in a file that can also be edited by hand', async () => {
    const row = {
      id: 'simplellm.agent',
      enabled: 1,
      settings_json: '{"commandTimeout":7}',
      granted_json: '["model","workspace:read","workspace:write","process:exec","web"]',
    }
    vi.mocked(select).mockImplementation(async (sql: string) =>
      sql.includes('plugin_state') ? [row] : [],
    )
    const file = 'simplellm.agent/config.json'
    const plugins = usePlugins()
    await plugins.load()
    expect(plugins.status('simplellm.agent')).toBe('on')
    expect(plugins.setting('simplellm.agent', 'commandTimeout')).toBe(7)
    expect(JSON.parse(pluginFiles.get(file) ?? '')).toEqual({ commandTimeout: 7 })
    expect(vi.mocked(execute).mock.calls.map(([sql]) => sql)).toEqual([
      "UPDATE plugin_state SET settings_json = '{}' WHERE id = $1",
    ])

    pluginFiles.set(file, '\uFEFF{"commandTimeout": 9, "mine": 1}')
    await Promise.all([
      plugins.saveSetting('simplellm.agent', 'instructions', 'Be brief'),
      plugins.setSkill('simplellm.agent', 'init', false),
    ])
    expect(JSON.parse(pluginFiles.get(file) ?? '')).toEqual({
      commandTimeout: 9,
      mine: 1,
      instructions: 'Be brief',
      'skill:init': false,
    })
    expect(plugins.setting('simplellm.agent', 'commandTimeout')).toBe(9)
  })

  it('starts a plugin again when a setting that needs it changes', async () => {
    const plugins = usePlugins()
    const id = 'simplellm.mcp'
    expect(plugins.status(id)).toBe('off')
    await plugins.setEnabled(id, true, true)
    const command = () => plugins.commands[`${id}:servers`]?.spec
    const first = command()
    expect(first).toBeDefined()

    await expect(plugins.saveSetting(id, 'servers', '{')).rejects.toThrow('not valid JSON')
    expect(plugins.status(id)).toBe('failed')
    await plugins.saveSetting(id, 'servers', '{"mcpServers":{}}')
    expect(plugins.status(id)).toBe('on')
    expect(command()).not.toBe(first)

    const second = command()
    await plugins.setSkill(id, 'other', false)
    expect(command()).toBe(second)
  })

  it('does not start a plugin whose config is broken, and leaves the file alone', async () => {
    const file = 'simplellm.agent/config.json'
    pluginFiles.set(file, '{"permission": "manual",}')
    const plugins = usePlugins()
    await expect(plugins.setEnabled('simplellm.agent', true, true)).rejects.toThrow(
      `${file} is not valid JSON`,
    )
    expect(plugins.activeModes).toEqual([])
    await expect(plugins.saveSetting('simplellm.agent', 'commandTimeout', 5)).rejects.toThrow(
      'not valid',
    )
    expect(pluginFiles.get(file)).toBe('{"permission": "manual",}')
  })

  it('starts chats with the permission set for the Agent, and in Manual for other plugins', async () => {
    const plugins = usePlugins()
    expect(plugins.defaultPermission('agent')).toBe('auto')
    await plugins.saveSetting('simplellm.agent', 'permission', 'plan')
    expect(plugins.defaultPermission('agent')).toBe('plan')

    const options = [{ value: 'auto', label: 'Auto' }]
    const eager = testManifest('local.eager', {
      contributes: {
        modes: [{ id: 'eager', label: 'Eager', folder: true }],
        settings: [{ key: 'permission', label: 'P', type: 'select', default: 'auto', options }],
      },
    })
    plugins.plugins.push({ manifest: eager, activate: vi.fn() })
    plugins.local['local.eager'] = '/dev/eager'
    expect(plugins.defaultPermission('eager')).toBe('manual')
  })

  it('keeps folders that fail to load listed with their error', async () => {
    localFolder('/dev/bad', { permissions: ['root'] })
    vi.mocked(select).mockImplementation(async (sql: string) =>
      sql.includes('local_plugins') ? [{ path: '/dev/bad' }, { path: '/dev/missing' }] : [],
    )
    const plugins = usePlugins()
    await plugins.load()
    expect(plugins.broken).toEqual([
      { path: '/dev/bad', error: 'Unknown permission: root' },
      { path: '/dev/missing', error: 'No such file' },
    ])
    await plugins.removeLocal('/dev/bad')
    expect(plugins.broken.map((b) => b.path)).toEqual(['/dev/missing'])
  })

  it('gives menu commands the chat only with the chats:read permission', async () => {
    const plugins = usePlugins()
    const chats = useChats()
    const c = chats.create()
    c.title = 'Trip'
    chats.messages[c.id] = [{ id: 'm1', role: 'user', variants: [{ content: 'hi' }], active: 0 }]

    localFolder('/dev/hello', {})
    await plugins.addLocal('/dev/hello')
    await plugins.setEnabled('local.hello', true, true)
    await plugins.runCommand('local.hello:hello', { conversation: c })
    expect(lastNotice()).toEqual({
      id: c.id,
      title: 'Trip',
      mode: 'chat',
      messages: [{ id: 'm1', role: 'user', content: 'hi' }],
    })

    localFolder('/dev/other', { id: 'local.other', permissions: [] })
    await plugins.addLocal('/dev/other')
    await plugins.setEnabled('local.other', true)
    await plugins.runCommand('local.other:hello', { conversation: c })
    expect(lastNotice()).toBeNull()
  })

  it('lists views while their plugin runs', async () => {
    const plugins = usePlugins()
    plugins.plugins.push({
      manifest: testManifest('test.view'),
      activate: (ctx) => ctx.views.register({ id: 'board', title: 'Board', html: '' }),
    })
    await plugins.setEnabled('test.view', true)
    expect(plugins.viewPages).toEqual([{ path: '/plugin/test.view/board', title: 'Board' }])
    await plugins.setEnabled('test.view', false)
    expect(plugins.viewPages).toEqual([])
  })

  it('runs the bundled clock and opens chats with the navigator', async () => {
    const plugins = usePlugins()
    const go = vi.fn()
    plugins.setNavigator(go)
    await plugins.setEnabled('simplellm.example', true)
    await plugins.runCommand('simplellm.example:show-time')
    expect(vi.mocked(toast).mock.lastCall?.[0]).toMatch(
      /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d \S+ \(UTC[+-]\d\d:\d\d\)$/,
    )
    await plugins.setEnabled('simplellm.agent', true, true)
    await plugins.runCommand('simplellm.agent:new-chat')
    expect(go).toHaveBeenCalledWith(`/c/${useChats().conversations[0]?.id}`)
  })

  it('only accepts modes listed in the manifest', async () => {
    const plugins = usePlugins()
    plugins.plugins.push({
      manifest: testManifest('test.mode'),
      activate: (ctx) => ctx.modes.register({ id: 'hidden', run() {} }),
    })
    await expect(plugins.setEnabled('test.mode', true)).rejects.toThrow('not listed in manifest')
  })
})
