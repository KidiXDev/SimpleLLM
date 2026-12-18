import { defineStore } from 'pinia'
import { computed, markRaw, ref } from 'vue'

import { execute, select } from '@/lib/db'
import { newId, type Conversation } from '@/lib/types'
import agent from '@/plugins/agent'
import { HOST_TOOLS, type HostToolSpec } from '@/plugins/host/tools'
import type { ModeSpec, Plugin } from '@/plugins/sdk'

import { useChats } from './chats'

export const HOST = 'host'

export type Answer = 'allow' | 'always' | 'deny'

export interface Reply {
  answer: Answer
  feedback?: string
}

interface Registered<T> {
  pluginId: string
  spec: T
}

const BUILTIN: Plugin[] = [agent]

export const usePlugins = defineStore('plugins', () => {
  const plugins = BUILTIN.map((p) => markRaw(p))
  const enabled = ref<Record<string, boolean>>({})
  const config = ref<Record<string, Record<string, number>>>({})
  const modes = ref<Record<string, Registered<ModeSpec>>>({})
  const tools = ref<Record<string, Registered<HostToolSpec>>>(
    Object.fromEntries(HOST_TOOLS.map((t) => [t.name, markRaw({ pluginId: HOST, spec: t })])),
  )
  const pending = ref<Record<string, (reply: Reply) => void>>({})
  const rules = ref<Record<string, string[]>>({})

  const byId = (id: string) => plugins.find((p) => p.manifest.id === id)
  const agentEnabled = computed(() => 'agent' in modes.value)

  function activate(plugin: Plugin) {
    const pluginId = plugin.manifest.id
    plugin.activate({
      modes: { register: (spec) => void (modes.value[spec.id] = markRaw({ pluginId, spec })) },
      tools: { register: (spec) => void (tools.value[spec.name] = markRaw({ pluginId, spec })) },
    })
  }

  function deactivate(pluginId: string) {
    const stopped = Object.keys(modes.value).filter((id) => modes.value[id]?.pluginId === pluginId)
    const chats = useChats()
    for (const c of chats.conversations) if (stopped.includes(c.mode)) chats.stop(c.id)
    for (const id of stopped) delete modes.value[id]
    for (const [name, t] of Object.entries(tools.value)) {
      if (t.pluginId === pluginId) delete tools.value[name]
    }
  }

  async function load() {
    const rows = await select<{ id: string; enabled: number; settings_json: string }>(
      'SELECT * FROM plugin_state',
    )
    for (const r of rows) {
      enabled.value[r.id] = r.enabled === 1
      config.value[r.id] = JSON.parse(r.settings_json) as Record<string, number>
    }
    for (const p of plugins) if (enabled.value[p.manifest.id]) activate(p)
  }

  async function saveState(id: string) {
    await execute(
      `INSERT INTO plugin_state (id, enabled, settings_json) VALUES ($1, $2, $3)
       ON CONFLICT(id) DO UPDATE SET enabled = excluded.enabled, settings_json = excluded.settings_json`,
      [id, enabled.value[id] ? 1 : 0, JSON.stringify(config.value[id] ?? {})],
    )
  }

  async function setEnabled(id: string, on: boolean) {
    const plugin = byId(id)
    if (!plugin || !!enabled.value[id] === on) return
    enabled.value[id] = on
    if (on) activate(plugin)
    else deactivate(id)
    await saveState(id)
  }

  function setting(id: string, key: string): number {
    const spec = byId(id)?.manifest.contributes.settings?.find((s) => s.key === key)
    const value = config.value[id]?.[key]
    if (!spec) return value ?? 0
    return typeof value === 'number' ? Math.min(Math.max(value, spec.min), spec.max) : spec.default
  }

  async function saveSetting(id: string, key: string, value: number) {
    config.value[id] = { ...config.value[id], [key]: value }
    await saveState(id)
  }

  /** Resolves when the user answers the approval for `itemId`; rejects if the run is stopped. */
  function ask(itemId: string, signal: AbortSignal): Promise<Reply> {
    return new Promise((resolve, reject) => {
      const abort = () => {
        delete pending.value[itemId]
        reject(signal.reason as Error)
      }
      if (signal.aborted) return abort()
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
    enabled,
    modes,
    tools,
    pending,
    agentEnabled,
    byId,
    load,
    setEnabled,
    setting,
    saveSetting,
    ask,
    answer,
    loadRules,
    addRule,
  }
})
