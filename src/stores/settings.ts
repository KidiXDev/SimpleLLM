import { defineStore } from 'pinia'
import { computed, ref } from 'vue'

import { execute, getSetting, select, setSetting } from '@/lib/db'
import { listModels, type Endpoint } from '@/lib/openai'
import { AUTO_COMPACT_TOKENS } from '@/lib/prompt'
import { deleteSecret, getSecret, setSecret } from '@/lib/secrets'
import type { WebSearchConfig } from '@/lib/tools'
import {
  newId,
  providerModelIds,
  unsetOptions,
  upsert,
  type ChatOptions,
  type Conversation,
  type Params,
  type Persona,
  type Provider,
  type ResolvedOptions,
  type SavedPrompt,
  type Workspace,
} from '@/lib/types'

export type Mascot = 'pixel' | 'mochi'
export type ChatWidth = 'narrow' | 'medium' | 'wide'
export type ReasoningView = 'normal' | 'thinking' | 'verbose'
export type SearchProvider = WebSearchConfig['provider']

export const MIN_CONTEXT_TOKENS = 1024

export const CHAT_WIDTHS = [
  { value: 'narrow', label: 'Narrow', className: 'max-w-2xl' },
  { value: 'medium', label: 'Medium', className: 'max-w-3xl' },
  { value: 'wide', label: 'Wide', className: 'max-w-5xl' },
] as const satisfies readonly { value: ChatWidth; label: string; className: string }[]

export const REASONING_VIEWS = [
  { value: 'normal', label: 'Normal' },
  { value: 'thinking', label: 'Thinking' },
  { value: 'verbose', label: 'Verbose' },
] as const satisfies readonly { value: ReasoningView; label: string }[]

export interface Prefs {
  defaultProviderId: string | null
  defaultModel: string | null
  defaultPersonaId: string | null
  searchProvider: SearchProvider
  firecrawlUrl: string
  mascot: Mascot
  chatWidth: ChatWidth
  reasoningView: ReasoningView
  contextTokens: number
  agentPanel: boolean
  sidePanelWidth: number | null
  wrapFiles: boolean
}

const DEFAULT_PREFS: Prefs = {
  defaultProviderId: null,
  defaultModel: null,
  defaultPersonaId: null,
  searchProvider: 'firecrawl',
  firecrawlUrl: 'https://api.firecrawl.dev',
  mascot: 'mochi',
  chatWidth: 'medium',
  reasoningView: 'normal',
  contextTokens: 32_768,
  agentPanel: true,
  sidePanelWidth: null,
  wrapFiles: true,
}

const FIRECRAWL_KEY = 'firecrawl'
const providerKey = (id: string) => `provider:${id}`

interface WorkspaceRow {
  id: string
  name: string
  provider_id: string | null
  model: string | null
  system_prompt: string
  params_json: string
  web_search: number
  vision: number
}

interface ProviderRow {
  id: string
  name: string
  base_url: string
  headers_json: string
  models_json: string
  context_limits_json: string
  model_id: string | null
  defaults_json: string
}

export const useSettings = defineStore('settings', () => {
  const providers = ref<Provider[]>([])
  const personas = ref<Persona[]>([])
  const workspaces = ref<Workspace[]>([])
  const prompts = ref<SavedPrompt[]>([])
  const prefs = ref<Prefs>({ ...DEFAULT_PREFS })
  const hasFirecrawlKey = ref(false)
  const canSearch = computed(
    () => prefs.value.searchProvider !== 'firecrawl' || hasFirecrawlKey.value,
  )

  const providerById = (id: string | null) => providers.value.find((p) => p.id === id)
  const personaById = (id: string | null) => personas.value.find((p) => p.id === id)
  const workspaceById = (id: string | null) => workspaces.value.find((w) => w.id === id)
  const defaultProvider = computed(
    () => providerById(prefs.value.defaultProviderId) ?? providers.value[0],
  )
  const defaultModel = computed(() => {
    const provider = defaultProvider.value
    if (!provider) return null
    const models = providerModelIds(provider)
    const preferred = prefs.value.defaultModel
    if (provider.id === prefs.value.defaultProviderId && preferred && models.includes(preferred)) {
      return preferred
    }
    return models[0] ?? null
  })

  function chatOptions(
    chat: Pick<Conversation, 'mode' | 'providerId'> &
      Partial<Pick<Conversation, 'model'> & ChatOptions>,
  ): ResolvedOptions {
    const { defaults: provider, contextLimits } = providerById(chat.providerId) ?? {}
    return {
      systemPrompt: chat.systemPrompt || provider?.systemPrompt || '',
      params: { ...provider?.params, ...chat.params },
      contextTokens:
        chat.contextTokens ??
        provider?.contextTokens ??
        contextLimits?.[chat.model ?? ''] ??
        prefs.value.contextTokens,
      compactTokens: chat.compactTokens ?? provider?.compactTokens ?? AUTO_COMPACT_TOKENS,
      webSearch: chat.webSearch ?? provider?.webSearch ?? chat.mode !== 'roleplay',
      vision: chat.vision ?? provider?.vision ?? true,
    }
  }

  async function load() {
    const rows = await select<ProviderRow>('SELECT * FROM providers ORDER BY created_at')
    providers.value = rows.map((r) => ({
      id: r.id,
      name: r.name,
      baseUrl: r.base_url,
      headers: JSON.parse(r.headers_json) as Record<string, string>,
      models: JSON.parse(r.models_json) as string[],
      contextLimits: JSON.parse(r.context_limits_json) as Record<string, number>,
      modelId: r.model_id,
      defaults: { ...unsetOptions(), ...(JSON.parse(r.defaults_json) as Partial<ChatOptions>) },
    }))
    personas.value = await select<Persona>(
      'SELECT id, name, description FROM personas ORDER BY created_at',
    )
    workspaces.value = (
      await select<WorkspaceRow>('SELECT * FROM workspaces ORDER BY created_at')
    ).map((r) => ({
      id: r.id,
      name: r.name,
      providerId: r.provider_id,
      model: r.model,
      systemPrompt: r.system_prompt,
      params: JSON.parse(r.params_json) as Params,
      webSearch: r.web_search === 1,
      vision: r.vision === 1,
    }))
    prompts.value = await select<SavedPrompt>(
      'SELECT id, command, content FROM prompts ORDER BY command',
    )
    prefs.value = { ...DEFAULT_PREFS, ...(await getSetting<Partial<Prefs>>('prefs', {})) }
    hasFirecrawlKey.value = Boolean(await getSecret(FIRECRAWL_KEY).catch(() => null))
  }

  async function savePrefs(patch: Partial<Prefs>) {
    prefs.value = { ...prefs.value, ...patch }
    await setSetting('prefs', prefs.value)
  }

  async function endpoint(providerId: string | null): Promise<Endpoint> {
    const p = providerById(providerId)
    if (!p) throw new Error('No provider selected')
    return { baseUrl: p.baseUrl, headers: p.headers, apiKey: await getSecret(providerKey(p.id)) }
  }

  /** `apiKey` undefined keeps the stored key, empty string removes it. */
  async function saveProvider(input: Omit<Provider, 'id'> & { id?: string }, apiKey?: string) {
    const provider: Provider = { ...input, id: input.id ?? newId() }
    if (apiKey !== undefined) {
      if (apiKey) await setSecret(providerKey(provider.id), apiKey)
      else await deleteSecret(providerKey(provider.id))
    }
    await execute(
      `INSERT INTO providers (id, name, base_url, headers_json, models_json, created_at, model_id,
         defaults_json, context_limits_json)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT(id) DO UPDATE SET name = excluded.name, base_url = excluded.base_url,
         headers_json = excluded.headers_json, models_json = excluded.models_json,
         model_id = excluded.model_id, defaults_json = excluded.defaults_json,
         context_limits_json = excluded.context_limits_json`,
      [
        provider.id,
        provider.name,
        provider.baseUrl,
        JSON.stringify(provider.headers),
        JSON.stringify(provider.models),
        Date.now(),
        provider.modelId,
        JSON.stringify(provider.defaults),
        JSON.stringify(provider.contextLimits),
      ],
    )
    upsert(providers.value, provider)
    if (!prefs.value.defaultProviderId) await savePrefs({ defaultProviderId: provider.id })
    return provider
  }

  async function refreshModels(providerId: string) {
    const provider = providerById(providerId)
    if (!provider) return
    const { models, contextLimits } = await listModels(await endpoint(providerId))
    if (provider !== providerById(providerId)) return
    await execute('UPDATE providers SET models_json = $1, context_limits_json = $2 WHERE id = $3', [
      JSON.stringify(models),
      JSON.stringify(contextLimits),
      providerId,
    ])
    Object.assign(provider, { models, contextLimits })
  }

  async function removeProvider(id: string) {
    await deleteSecret(providerKey(id))
    await execute('DELETE FROM providers WHERE id = $1', [id])
    providers.value = providers.value.filter((p) => p.id !== id)
    if (prefs.value.defaultProviderId === id) {
      await savePrefs({ defaultProviderId: providers.value[0]?.id ?? null, defaultModel: null })
    }
  }

  async function setFirecrawlKey(key: string) {
    if (key) await setSecret(FIRECRAWL_KEY, key)
    else await deleteSecret(FIRECRAWL_KEY)
    hasFirecrawlKey.value = Boolean(key)
  }

  async function webSearchConfig(): Promise<WebSearchConfig | null> {
    const provider = prefs.value.searchProvider
    if (provider !== 'firecrawl') return { provider }
    const apiKey = await getSecret(FIRECRAWL_KEY)
    return apiKey ? { provider, baseUrl: prefs.value.firecrawlUrl, apiKey } : null
  }

  async function savePersona(persona: Persona) {
    await execute(
      `INSERT INTO personas (id, name, description, created_at) VALUES ($1, $2, $3, $4)
       ON CONFLICT(id) DO UPDATE SET name = excluded.name, description = excluded.description`,
      [persona.id, persona.name, persona.description, Date.now()],
    )
    upsert(personas.value, persona)
  }

  async function removePersona(id: string) {
    await execute('DELETE FROM personas WHERE id = $1', [id])
    personas.value = personas.value.filter((p) => p.id !== id)
    if (prefs.value.defaultPersonaId === id) await savePrefs({ defaultPersonaId: null })
  }

  async function saveWorkspace(workspace: Workspace) {
    await execute(
      `INSERT INTO workspaces (id, name, provider_id, model, system_prompt, params_json, web_search,
         vision, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT(id) DO UPDATE SET name = excluded.name, provider_id = excluded.provider_id,
         model = excluded.model, system_prompt = excluded.system_prompt,
         params_json = excluded.params_json, web_search = excluded.web_search,
         vision = excluded.vision`,
      [
        workspace.id,
        workspace.name,
        workspace.providerId,
        workspace.model,
        workspace.systemPrompt,
        JSON.stringify(workspace.params),
        workspace.webSearch ? 1 : 0,
        workspace.vision ? 1 : 0,
        Date.now(),
      ],
    )
    upsert(workspaces.value, workspace)
  }

  async function removeWorkspace(id: string) {
    await execute('DELETE FROM workspaces WHERE id = $1', [id])
    workspaces.value = workspaces.value.filter((w) => w.id !== id)
  }

  async function savePrompt(prompt: SavedPrompt) {
    await execute(
      `INSERT INTO prompts (id, command, content, created_at) VALUES ($1, $2, $3, $4)
       ON CONFLICT(id) DO UPDATE SET command = excluded.command, content = excluded.content`,
      [prompt.id, prompt.command, prompt.content, Date.now()],
    )
    upsert(prompts.value, prompt)
    prompts.value.sort((a, b) => a.command.localeCompare(b.command))
  }

  async function removePrompt(id: string) {
    await execute('DELETE FROM prompts WHERE id = $1', [id])
    prompts.value = prompts.value.filter((p) => p.id !== id)
  }

  return {
    providers,
    personas,
    workspaces,
    prompts,
    prefs,
    hasFirecrawlKey,
    canSearch,
    defaultProvider,
    defaultModel,
    providerById,
    personaById,
    workspaceById,
    chatOptions,
    load,
    savePrefs,
    endpoint,
    saveProvider,
    refreshModels,
    removeProvider,
    setFirecrawlKey,
    webSearchConfig,
    savePersona,
    removePersona,
    saveWorkspace,
    removeWorkspace,
    savePrompt,
    removePrompt,
  }
})
