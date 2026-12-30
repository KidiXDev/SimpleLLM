import type {
  CommandMenu,
  CommandSpec,
  ModeSpec,
  PluginPermission,
  SettingValue,
  ViewSpec,
} from '@plugins/sdk'
import { invoke } from '@tauri-apps/api/core'
import { useWindowFocus } from '@vueuse/core'
import { defineStore } from 'pinia'
import { computed, markRaw, ref, watch } from 'vue'
import { toast } from 'vue-sonner'

import { execute, select } from '@/lib/db'
import { errorText, reportError } from '@/lib/notify'
import { newId, type Conversation, type Permission } from '@/lib/types'
import { chatSnapshot, createApi } from '@/plugins/host/api'
import {
  configFile,
  deleteData,
  readJson,
  storageFile,
  storageKey,
  updateJson,
} from '@/plugins/host/data'
import { compatible, parseManifest, settingValue } from '@/plugins/host/manifest'
import type { HostPlugin } from '@/plugins/host/methods'
import {
  createSkill,
  fromFile,
  loadSkills,
  uniqueSkills,
  type Skill,
  type SkillFile,
} from '@/plugins/host/skills'
import { HOST_TOOLS, listFiles, readText, type HostToolSpec } from '@/plugins/host/tools'
import { workerPlugin } from '@/plugins/host/worker'

import { useChats } from './chats'

export const HOST = 'host'

export type Answer = 'allow' | 'always' | 'deny'

export interface Reply {
  answer: Answer
  feedback?: string
}

export type PluginStatus = 'off' | 'on' | 'review' | 'incompatible' | 'failed'

interface Registered<T> {
  pluginId: string
  spec: T
}

interface StateRow {
  id: string
  enabled: number
  settings_json: string
  granted_json: string
}

const BUNDLED = import.meta.glob<string>(
  ['/plugins/*/{manifest.json,main.js}', '/plugins/*/skills/**/*.md'],
  { eager: true, query: '?raw', import: 'default' },
)

const SKILL_FILE = 'SKILL.md'

const skillKey = (name: string) => `skill:${name}`

async function readBundled(path: string): Promise<string> {
  const content = BUNDLED[path]
  if (content === undefined) throw new Error(`No such file: ${path}`)
  return content
}

const bundledSkills = (plugin: string): Skill[] =>
  Object.entries(BUNDLED).flatMap(([path, content]) => {
    const [folder = '', rest] = path.split(`/${SKILL_FILE}`)
    const name = folder.slice(`${plugin}/skills/`.length)
    if (rest !== '' || !folder.startsWith(`${plugin}/skills/`) || name.includes('/')) return []
    return [createSkill(name, content, null, (file) => readBundled(`${folder}/${file}`))]
  })

/** The plugins in the repository's plugins folder. They run exactly like local ones. */
const bundledPlugins = (): HostPlugin[] =>
  Object.entries(BUNDLED)
    .filter(([path]) => path.endsWith('/manifest.json'))
    .map(([path, json]) => {
      const manifest = parseManifest(json)
      const folder = path.replace('/manifest.json', '')
      return {
        ...workerPlugin(manifest, BUNDLED[`${folder}/${manifest.main}`] ?? ''),
        skills: bundledSkills(folder),
      }
    })

async function localSkills(plugin: string): Promise<Skill[]> {
  const { entries } = await listFiles(plugin, 'skills', 2).catch(() => ({ entries: [] }))
  const files = entries.filter((e) => /^skills\/[^/]+\/SKILL\.md$/.test(e))
  return Promise.all(
    files.map(async (file) => {
      const name = file.split('/')[1] ?? ''
      const { content } = await readText(plugin, file)
      return createSkill(name, content, `${plugin}/skills/${name}`)
    }),
  )
}

async function readLocal(path: string): Promise<HostPlugin> {
  const read = async (file: string) => (await readText(path, file)).content
  const manifest = parseManifest(await read('manifest.json'))
  const code = await read(manifest.main)
  return { ...workerPlugin(manifest, code), skills: await localSkills(path) }
}

export const usePlugins = defineStore('plugins', () => {
  const plugins = ref<HostPlugin[]>(bundledPlugins().map((p) => markRaw(p)))
  /** Folder of each local plugin, by plugin id. */
  const local = ref<Record<string, string>>({})
  const broken = ref<{ path: string; error: string }[]>([])
  const enabled = ref<Record<string, boolean>>({})
  const granted = ref<Record<string, PluginPermission[]>>({})
  const active = ref<Record<string, boolean>>({})
  const failures = ref<Record<string, string>>({})
  const config = ref<Record<string, Record<string, unknown>>>({})
  /** Config from before it had a file, until it is moved out of the database. */
  const oldConfig = new Map<string, Record<string, unknown>>()
  const modes = ref<Record<string, Registered<ModeSpec>>>({})
  const tools = ref<Record<string, Registered<HostToolSpec>>>(
    Object.fromEntries(HOST_TOOLS.map((t) => [t.name, markRaw({ pluginId: HOST, spec: t })])),
  )
  const commands = ref<Record<string, Registered<CommandSpec>>>({})
  const views = ref<Record<string, Registered<ViewSpec>>>({})
  const pending = ref<Record<string, (reply: Reply) => void>>({})
  const rules = ref<Record<string, string[]>>({})

  const byId = (id: string) => plugins.value.find((p) => p.manifest.id === id)
  const routing = { go: (_path: string): unknown => undefined }

  /** The plugin that runs a mode, or one that would once it is turned on. */
  const modePlugin = (mode: string) =>
    byId(modes.value[mode]?.pluginId ?? '') ??
    plugins.value.find((p) => p.manifest.contributes.modes.some((m) => m.id === mode))
  const modeInfo = (mode: string) =>
    modePlugin(mode)?.manifest.contributes.modes.find((m) => m.id === mode)
  const activeModes = computed(() => Object.keys(modes.value).flatMap((id) => modeInfo(id) ?? []))
  const viewPages = computed(() =>
    Object.values(views.value).map(({ pluginId, spec }) => ({
      path: `/plugin/${pluginId}/${spec.id}`,
      title: spec.title,
    })),
  )

  /** Permissions the manifest asks for that the user has not approved. */
  function missing(id: string): PluginPermission[] {
    const have = granted.value[id] ?? []
    return (byId(id)?.manifest.permissions ?? []).filter((p) => !have.includes(p))
  }

  function status(id: string): PluginStatus {
    const plugin = byId(id)
    if (!plugin || !compatible(plugin.manifest)) return 'incompatible'
    if (active.value[id]) return 'on'
    if (!enabled.value[id]) return 'off'
    if (missing(id).length) return 'review'
    return 'failed'
  }

  async function activate(plugin: HostPlugin) {
    const { id: pluginId, contributes } = plugin.manifest
    const claim = <T>(registry: Record<string, Registered<T>>, key: string, spec: T) => {
      const owner = registry[key]?.pluginId
      if (owner && owner !== pluginId) throw new Error(`${key} is already registered by ${owner}`)
      registry[key] = markRaw({ pluginId, spec })
    }
    try {
      await plugin.activate({
        modes: {
          register(spec) {
            if (!contributes.modes.some((m) => m.id === spec.id)) {
              throw new Error(`Mode ${spec.id} is not listed in manifest.json`)
            }
            claim(modes.value, spec.id, spec)
          },
        },
        tools: { register: (spec) => claim(tools.value, spec.name, spec) },
        commands: { register: (spec) => claim(commands.value, `${pluginId}:${spec.id}`, spec) },
        views: { register: (spec) => claim(views.value, `${pluginId}:${spec.id}`, spec) },
        api: createApi(plugin.manifest, {
          setting: (key) => setting(pluginId, key),
          createChat,
          navigate: (path) => routing.go(path),
        }),
      })
      active.value[pluginId] = true
      delete failures.value[pluginId]
    } catch (e) {
      deactivate(pluginId)
      failures.value[pluginId] = errorText(e)
      throw e
    }
  }

  function deactivate(pluginId: string) {
    const stopped = Object.keys(modes.value).filter((id) => modes.value[id]?.pluginId === pluginId)
    const chats = useChats()
    for (const c of chats.conversations) {
      if (c.agent && stopped.includes(c.agent.mode)) chats.stop(c.id)
    }
    for (const id of stopped) delete modes.value[id]
    const registries: Record<string, Registered<unknown>>[] = [
      tools.value,
      commands.value,
      views.value,
    ]
    for (const registry of registries) {
      for (const [key, entry] of Object.entries(registry)) {
        if (entry.pluginId === pluginId) delete registry[key]
      }
    }
    byId(pluginId)?.deactivate?.()
    delete active.value[pluginId]
  }

  async function loadConfig(id: string) {
    const file = configFile(id)
    const old = oldConfig.get(id)
    if (old) {
      await updateJson(file, (values) => ({ ...values, ...old }))
      await execute("UPDATE plugin_state SET settings_json = '{}' WHERE id = $1", [id])
      oldConfig.delete(id)
    }
    config.value[id] = await readJson(file)
  }

  watch(useWindowFocus(), async (focused) => {
    if (!focused) return
    for (const id of Object.keys(config.value)) await loadConfig(id).catch(reportError)
  })

  /**
   * Starts a plugin that is enabled, compatible and approved. A failure is shown in Settings, also
   * for a config that can't be read: the defaults could allow more than the user chose.
   */
  async function start(plugin: HostPlugin) {
    const id = plugin.manifest.id
    try {
      await loadConfig(id)
      if (!enabled.value[id] || !compatible(plugin.manifest) || missing(id).length) return
      await activate(plugin)
    } catch (e) {
      failures.value[id] = errorText(e)
      console.error(`Plugin ${id} failed to start`, e)
    }
  }

  async function addPlugin(plugin: HostPlugin, path: string) {
    const id = plugin.manifest.id
    if (byId(id)) throw new Error(`A plugin with the id ${id} is already installed`)
    plugins.value.push(markRaw(plugin))
    local.value[id] = path
    await start(plugin)
  }

  async function load() {
    const rows = await select<StateRow>('SELECT * FROM plugin_state')
    for (const r of rows) {
      enabled.value[r.id] = r.enabled === 1
      const old = JSON.parse(r.settings_json) as Record<string, unknown>
      if (Object.keys(old).length) oldConfig.set(r.id, old)
      granted.value[r.id] = JSON.parse(r.granted_json) as PluginPermission[]
    }
    const folders = await select<{ path: string }>(
      'SELECT path FROM local_plugins ORDER BY added_at',
    )
    for (const { path } of folders) {
      try {
        await addPlugin(await readLocal(path), path)
      } catch (e) {
        broken.value.push({ path, error: errorText(e) })
      }
    }
    for (const p of plugins.value) if (!local.value[p.manifest.id]) await start(p)
  }

  async function saveState(id: string) {
    await execute(
      `INSERT INTO plugin_state (id, enabled, granted_json) VALUES ($1, $2, $3)
       ON CONFLICT(id) DO UPDATE SET enabled = excluded.enabled,
         granted_json = excluded.granted_json`,
      [id, enabled.value[id] ? 1 : 0, JSON.stringify(granted.value[id] ?? [])],
    )
  }

  /** Turns a plugin on or off. Pass `approve` once the user has seen the permissions. */
  async function setEnabled(id: string, on: boolean, approve = false) {
    const plugin = byId(id)
    if (!plugin) return
    if (!on) {
      deactivate(id)
      delete failures.value[id]
      enabled.value[id] = false
      await saveState(id)
      return
    }
    if (!compatible(plugin.manifest)) {
      throw new Error(`${plugin.manifest.name} needs a newer SimpleLLM`)
    }
    if (approve) granted.value[id] = [...plugin.manifest.permissions]
    if (missing(id).length) throw new Error(`Approve access for ${plugin.manifest.name} first`)
    await loadConfig(id)
    enabled.value[id] = true
    await saveState(id)
    if (!active.value[id]) await activate(plugin)
  }

  async function addLocal(path: string) {
    const plugin = await readLocal(path)
    await addPlugin(plugin, path)
    await execute(
      'INSERT INTO local_plugins (path, added_at) VALUES ($1, $2) ON CONFLICT(path) DO NOTHING',
      [path, Date.now()],
    )
    return plugin.manifest
  }

  /** Reads a local plugin's files again and restarts it if it was running. */
  async function reloadLocal(id: string) {
    const path = local.value[id]
    if (!path) return
    const next = await readLocal(path)
    if (next.manifest.id !== id) throw new Error('The plugin id changed. Remove and load it again.')
    deactivate(id)
    delete failures.value[id]
    plugins.value = plugins.value.map((p) => (p.manifest.id === id ? markRaw(next) : p))
    await start(next)
  }

  async function removeLocal(path: string) {
    const id = Object.keys(local.value).find((key) => local.value[key] === path)
    if (id) {
      deactivate(id)
      plugins.value = plugins.value.filter((p) => p.manifest.id !== id)
      delete local.value[id]
      delete enabled.value[id]
      delete granted.value[id]
      delete config.value[id]
      await execute('DELETE FROM plugin_state WHERE id = $1', [id])
      await execute('DELETE FROM settings WHERE key = $1', [storageKey(id)])
      await deleteData(configFile(id))
      await deleteData(storageFile(id))
    }
    broken.value = broken.value.filter((b) => b.path !== path)
    await execute('DELETE FROM local_plugins WHERE path = $1', [path])
  }

  function setting(id: string, key: string): SettingValue | undefined {
    const spec = byId(id)?.manifest.contributes.settings.find((s) => s.key === key)
    return spec && settingValue(spec, config.value[id]?.[key])
  }

  async function saveSetting(id: string, key: string, value: SettingValue) {
    config.value[id] = await updateJson(configFile(id), (values) => ({ ...values, [key]: value }))
  }

  const skillOn = (id: string, name: string) => config.value[id]?.[skillKey(name)] !== false
  const setSkill = (id: string, name: string, on: boolean) => saveSetting(id, skillKey(name), on)

  /** The skills in the plugin's data folder, then those it brings itself. */
  async function pluginSkills(id: string): Promise<Skill[]> {
    const added = (await invoke<SkillFile[] | null>('plugin_skills', { id })) ?? []
    return uniqueSkills([...added.map(fromFile), ...(byId(id)?.skills ?? [])])
  }

  /** Skills a chat in this mode can use when it works in the given folders. */
  async function skillsFor(mode: string, roots: readonly string[]): Promise<Skill[]> {
    const owner = modePlugin(mode)?.manifest.id ?? ''
    const running = plugins.value.map((p) => p.manifest.id).filter((id) => active.value[id])
    const contributed = await Promise.all(
      running.map(async (id) => (await pluginSkills(id)).filter((s) => skillOn(id, s.name))),
    )
    return loadSkills(roots, setting(owner, 'homeSkills') !== false, contributed.flat())
  }

  /** The mode's own setting for new chats. A plugin from outside the app always starts in Manual. */
  function defaultPermission(mode: string): Permission {
    const id = modePlugin(mode)?.manifest.id
    const chosen = id && !local.value[id] ? setting(id, 'permission') : undefined
    return chosen === 'auto' || chosen === 'plan' ? chosen : 'manual'
  }

  function menuCommands(menu: CommandMenu) {
    return Object.entries(commands.value)
      .filter(([, { spec }]) => (spec.menus ?? ['palette']).includes(menu))
      .map(([key, { spec }]) => ({ key, id: spec.id, label: spec.label }))
  }

  /** Creates a chat in 'chat' or a plugin's mode that is turned on. */
  function createChat(options: Parameters<ReturnType<typeof useChats>['create']>[0] = {}) {
    const { mode = 'chat' } = options
    if (mode !== 'chat' && !Object.hasOwn(modes.value, mode))
      throw new Error(`Unknown mode: ${mode}`)
    return useChats().create(options)
  }

  /** Runs a command; menu commands get the chat and message they were opened on. */
  async function runCommand(
    key: string,
    target: { conversation?: Conversation; messageId?: string } = {},
  ) {
    const entry = commands.value[key]
    if (!entry) return
    const readsChats = byId(entry.pluginId)?.manifest.permissions.includes('chats:read')
    const c = readsChats ? target.conversation : undefined
    const chat = c ? chatSnapshot(c, await useChats().loadMessages(c.id)) : null
    await entry.spec.run({
      chat,
      message: chat?.messages.find((m) => m.id === target.messageId) ?? null,
      notify: (message) => void toast(message),
      copy: (text) => navigator.clipboard.writeText(text),
      newChat: async (mode) => {
        const from = target.conversation
        const next = createChat({ mode, projectId: from?.projectId ?? null })
        if (next.agent && from?.agent) next.agent.root = from.agent.root
        await routing.go(`/c/${next.id}`)
      },
    })
  }

  /** Resolves when the user answers the approval for `itemId`; rejects if the run is stopped. */
  function ask(itemId: string, signal: AbortSignal): Promise<Reply> {
    return new Promise((resolve, reject) => {
      const abort = () => {
        delete pending.value[itemId]
        reject(signal.reason as Error)
      }
      if (signal.aborted) {
        abort()
        return
      }
      signal.addEventListener('abort', abort, { once: true })
      pending.value[itemId] = (reply) => {
        signal.removeEventListener('abort', abort)
        delete pending.value[itemId]
        resolve(reply)
      }
    })
  }

  const answer = (itemId: string, value: Answer, feedback?: string) =>
    pending.value[itemId]?.({ answer: value, ...(feedback ? { feedback } : {}) })

  async function loadRules(c: Conversation): Promise<string[]> {
    if (!rules.value[c.id]) {
      const rows = c.private
        ? []
        : await select<{ rule: string }>(
            'SELECT rule FROM agent_rules WHERE conversation_id = $1',
            [c.id],
          )
      rules.value[c.id] = rows.map((r) => r.rule)
    }
    return rules.value[c.id] ?? []
  }

  async function addRule(c: Conversation, rule: string) {
    const list = await loadRules(c)
    if (list.includes(rule)) return
    list.push(rule)
    if (c.private) return
    await execute(
      'INSERT INTO agent_rules (id, conversation_id, rule, created_at) VALUES ($1, $2, $3, $4)',
      [newId(), c.id, rule, Date.now()],
    )
  }
  return {
    plugins,
    local,
    broken,
    enabled,
    failures,
    modes,
    tools,
    commands,
    views,
    pending,
    activeModes,
    modePlugin,
    modeInfo,
    setNavigator: (go: (path: string) => unknown) => void (routing.go = go),
    viewPages,
    byId,
    missing,
    status,
    load,
    setEnabled,
    addLocal,
    reloadLocal,
    removeLocal,
    setting,
    saveSetting,
    skillOn,
    setSkill,
    pluginSkills,
    skillsFor,
    defaultPermission,
    menuCommands,
    runCommand,
    ask,
    answer,
    loadRules,
    addRule,
  }
})
