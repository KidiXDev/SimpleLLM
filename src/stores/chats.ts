import { defineStore } from 'pinia'
import { computed, markRaw, ref } from 'vue'

import type { ImportedChat } from '@/lib/chatImport'
import { execute, select } from '@/lib/db'
import { errorText } from '@/lib/notify'
import { completeChat, streamChat, type ToolDef } from '@/lib/openai'
import { buildMessages, compactAt, greetings, promptBudget, type PromptContext } from '@/lib/prompt'
import { cleanTitle, titlePrompt } from '@/lib/title'
import { createFileTool, runTool, webSearchTool } from '@/lib/tools'
import {
  activeVariant,
  newId,
  type AgentConfig,
  type Attachment,
  type ChatMode,
  type Conversation,
  type Message,
  type Params,
  type Permission,
  type ToolStep,
} from '@/lib/types'
import { addUsage } from '@/lib/usage'
import { createSessions, searchSessions } from '@/plugins/host/data'
import { folderName, withFolder } from '@/plugins/host/folders'
import { compactHistory, deleteSnapshots, revertRun, runMode } from '@/plugins/host/runs'
import { deleteTemp } from '@/plugins/host/temp'

import { useCharacters } from './characters'
import { usePlugins } from './plugins'
import { useProjects } from './projects'
import { useSettings } from './settings'

const MAX_TOOL_ROUNDS = 3
const TOOLS_REFUSED = /HTTP [45]\d\d: .*\btools?\b/is
const NEW_TITLE = 'New chat'

const fromFlag = (flag: number | null) => (typeof flag === 'number' ? flag === 1 : null)
const toFlag = (value: boolean | null) => (value === null ? null : Number(value))
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

interface ConversationRow {
  id: string
  title: string
  mode: ChatMode
  provider_id: string | null
  model: string | null
  system_prompt: string
  params_json: string
  context_tokens: number | null
  compact_tokens: number | null
  web_search: number | null
  vision: number | null
  character_id: string | null
  persona_id: string | null
  pinned: number
  archived: number
  workspace_id: string | null
  project_id: string | null
  created_at: number
  updated_at: number
  agent_mode: string | null
  root: string | null
  permission: Permission | null
}

interface ExportedChat {
  version: 1
  conversation: Conversation
  messages: Message[]
}

async function saveConversation(c: Conversation) {
  if (c.private) return
  await execute(
    `INSERT INTO conversations (id, title, mode, provider_id, model, system_prompt, params_json,
       web_search, character_id, persona_id, created_at, updated_at, pinned, archived,
       workspace_id, project_id, context_tokens, vision, compact_tokens)
     VALUES ($1, $2,
       CASE WHEN $3 = 'roleplay' AND $9 IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM characters WHERE id = $9) THEN 'chat' ELSE $3 END,
       $4, $5, $6, $7, $8, (SELECT id FROM characters WHERE id = $9), $10, $11, $12, $13, $14,
       $15, $16, $17, $18, $19)
     ON CONFLICT(id) DO UPDATE SET title = excluded.title, provider_id = excluded.provider_id,
       model = excluded.model, system_prompt = excluded.system_prompt,
       params_json = excluded.params_json, web_search = excluded.web_search,
       persona_id = excluded.persona_id, updated_at = excluded.updated_at,
       pinned = excluded.pinned, archived = excluded.archived,
       workspace_id = excluded.workspace_id, project_id = excluded.project_id,
       context_tokens = excluded.context_tokens, vision = excluded.vision,
       compact_tokens = excluded.compact_tokens`,
    [
      c.id,
      c.title,
      c.mode,
      c.providerId,
      c.model,
      c.systemPrompt,
      JSON.stringify(c.params),
      toFlag(c.webSearch),
      c.characterId,
      c.personaId,
      c.createdAt,
      c.updatedAt,
      c.pinned ? 1 : 0,
      c.archived ? 1 : 0,
      c.workspaceId,
      c.projectId,
      c.contextTokens,
      toFlag(c.vision),
      c.compactTokens,
    ],
  )
  if (c.agent) {
    await execute(
      `INSERT INTO agent_chats (conversation_id, root, permission, mode) VALUES ($1, $2, $3, $4)
       ON CONFLICT(conversation_id) DO UPDATE SET root = excluded.root,
         permission = excluded.permission, mode = excluded.mode`,
      [c.id, c.agent.root, c.agent.permission, c.agent.mode],
    )
  }
}

/** Chats restored from a backup have no row in agent_chats, so they fall back to this. */
const DEFAULT_AGENT: AgentConfig = { mode: 'agent', root: '', permission: 'manual' }

function markInterrupted(m: Message) {
  for (const v of m.variants) {
    if (v.run?.status !== 'running') continue
    v.run.status = 'interrupted'
    for (const item of v.run.items) {
      if (item.type === 'tool' && (item.status === 'awaiting' || item.status === 'running')) {
        item.status = 'error'
        item.result = JSON.stringify({ error: 'Interrupted' })
      }
    }
  }
}

const sessionOwner = (mode: string) => usePlugins().modePlugin(mode)?.manifest.id ?? mode

async function searchSaved(query: string): Promise<string[]> {
  const pattern = `%${query.replace(/[\\%_]/g, '\\$&')}%`
  const rows = await select<{ conversation_id: string }>(
    `SELECT DISTINCT m.conversation_id FROM messages m, json_each(m.data_json, '$.variants') v
     WHERE json_extract(v.value, '$.content') LIKE $1 ESCAPE '\\'`,
    [pattern],
  )
  return rows.map((r) => r.conversation_id)
}

async function searchMessages(query: string): Promise<Set<string>> {
  return new Set([...(await searchSaved(query)), ...(await searchSessions(query))])
}

export const useChats = defineStore('chats', () => {
  const settings = useSettings()
  const characters = useCharacters()
  const projects = useProjects()

  const conversations = ref<Conversation[]>([])
  const messages = ref<Record<string, Message[]>>({})
  const running = ref<Record<string, AbortController>>({})
  const compacting = ref(new Set<string>())
  const persisted = new Set<string>()
  const sessions = createSessions()

  const started = (c: Conversation) => messages.value[c.id]?.length !== 0 || persisted.has(c.id)
  const sorted = computed(() =>
    conversations.value.filter(started).toSorted((a, b) => b.updatedAt - a.updatedAt),
  )
  const byId = (id: string) => conversations.value.find((c) => c.id === id)
  const isRunning = (id: string) => id in running.value
  const busy = computed(() => Object.keys(running.value).length > 0)
  const lastResult = ref<{ ok: boolean; at: number }>()

  async function load() {
    const rows = await select<ConversationRow>(
      `SELECT c.*, a.mode AS agent_mode, a.root, a.permission FROM conversations c
       LEFT JOIN agent_chats a ON a.conversation_id = c.id`,
    )
    for (const r of rows) persisted.add(r.id)
    conversations.value = rows.map((r) => ({
      id: r.id,
      title: r.title,
      mode: r.mode,
      providerId: r.provider_id,
      model: r.model,
      systemPrompt: r.system_prompt,
      params: JSON.parse(r.params_json) as Params,
      contextTokens: r.context_tokens,
      compactTokens: r.compact_tokens,
      webSearch: fromFlag(r.web_search),
      vision: fromFlag(r.vision),
      characterId: r.character_id,
      personaId: r.persona_id,
      private: false,
      pinned: r.pinned === 1,
      archived: r.archived === 1,
      workspaceId: r.workspace_id,
      projectId: r.project_id,
      agent:
        r.mode === 'agent'
          ? {
              mode: r.agent_mode ?? DEFAULT_AGENT.mode,
              root: r.root ?? DEFAULT_AGENT.root,
              permission: r.permission ?? DEFAULT_AGENT.permission,
            }
          : null,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }))
  }

  /** Messages still in the database, from an older version or a restored backup, move to the file. */
  async function loadSession(id: string, mode: string, rows: Message[]): Promise<Message[]> {
    const saved = await sessions.load(id)
    if (!rows.length) return saved
    const list = [...new Map([...saved, ...rows].map((m) => [m.id, m])).values()]
    await sessions.save(sessionOwner(mode), id, list)
    await execute('DELETE FROM messages WHERE conversation_id = $1', [id])
    return list
  }

  async function saveSession(id: string, mode: string) {
    const list = messages.value[id]
    if (list) await sessions.save(sessionOwner(mode), id, list)
  }

  async function loadMessages(id: string): Promise<Message[]> {
    const cached = messages.value[id]
    if (cached) return cached
    const rows = persisted.has(id)
      ? await select<{ data_json: string }>(
          'SELECT data_json FROM messages WHERE conversation_id = $1 ORDER BY idx',
          [id],
        )
      : []
    let list = rows.map((r) => JSON.parse(r.data_json) as Message)
    const agent = byId(id)?.agent
    if (agent && persisted.has(id)) list = await loadSession(id, agent.mode, list)
    const loaded = messages.value[id]
    if (loaded) return loaded
    if (!(id in running.value)) list.forEach(markInterrupted)
    messages.value[id] = list
    return messages.value[id]
  }

  async function saveMessage(c: Conversation, m: Message) {
    if (c.private || !persisted.has(c.id)) return
    if (c.agent) {
      await saveSession(c.id, c.agent.mode)
      return
    }
    await execute(
      `INSERT INTO messages (id, conversation_id, idx, data_json)
       VALUES ($1, $2, (SELECT COALESCE(MAX(idx), -1) + 1 FROM messages WHERE conversation_id = $2), $3)
       ON CONFLICT(id) DO UPDATE SET data_json = excluded.data_json`,
      [m.id, c.id, JSON.stringify(m)],
    )
  }

  async function ensurePersisted(c: Conversation) {
    if (c.private || persisted.has(c.id)) return
    await saveConversation(c)
    persisted.add(c.id)
    if (c.agent) await saveSession(c.id, c.agent.mode)
    else for (const m of messages.value[c.id] ?? []) await saveMessage(c, m)
  }

  async function update(c: Conversation, patch: Partial<Conversation>) {
    Object.assign(c, patch, { updatedAt: Date.now() })
    if (persisted.has(c.id)) await saveConversation(c)
  }

  function create(
    options: {
      mode?: string
      characterId?: string
      private?: boolean
      workspaceId?: string | null
      projectId?: string | null
    } = {},
  ) {
    const provider = settings.defaultProvider
    const character = characters.byId(options.characterId ?? null)
    const persona = settings.personaById(settings.prefs.defaultPersonaId)
    const project = projects.byId(options.projectId ?? null)
    const workspace = settings.workspaceById(options.workspaceId ?? project?.workspaceId ?? null)
    const workspaceProvider = settings.providerById(workspace?.providerId ?? null)
    const agentMode = !character && options.mode !== 'chat' && options.mode
    const now = Date.now()
    const c: Conversation = {
      id: newId(),
      title: character?.card.data.name ?? NEW_TITLE,
      mode: character ? 'roleplay' : agentMode ? 'agent' : 'chat',
      providerId: (workspaceProvider ?? provider)?.id ?? null,
      model: (workspaceProvider && workspace?.model) || settings.defaultModel,
      systemPrompt: workspace?.systemPrompt ?? '',
      params: { ...workspace?.params },
      contextTokens: null,
      compactTokens: null,
      webSearch: workspace?.webSearch ?? null,
      vision: workspace?.vision ?? null,
      characterId: character?.id ?? null,
      personaId: persona?.id ?? null,
      private: options.private ?? false,
      pinned: false,
      archived: false,
      workspaceId: workspace?.id ?? null,
      projectId: project?.id ?? null,
      agent: agentMode
        ? { mode: agentMode, root: '', permission: usePlugins().defaultPermission(agentMode) }
        : null,
      createdAt: now,
      updatedAt: now,
    }
    const greetingVariants = character ? greetings(character.card.data, persona) : []
    messages.value[c.id] = greetingVariants.length
      ? [
          {
            id: newId(),
            role: 'assistant',
            variants: greetingVariants.map((content) => ({ content })),
            active: 0,
          },
        ]
      : []
    conversations.value.push(c)
    return c
  }

  async function remove(id: string) {
    stop(id)
    if (byId(id)?.mode === 'agent') {
      deleteSnapshots(id).catch((e: unknown) => console.warn('Snapshot cleanup failed', e))
      deleteTemp(id).catch((e: unknown) => console.warn('Temporary folder cleanup failed', e))
    }
    conversations.value = conversations.value.filter((c) => c.id !== id)
    delete messages.value[id]
    if (!persisted.delete(id)) return
    await execute('DELETE FROM messages WHERE conversation_id = $1', [id])
    await execute('DELETE FROM conversations WHERE id = $1', [id])
    await sessions.remove(id)
  }

  async function removeCharacter(id: string) {
    await characters.remove(id)
    for (const c of conversations.value) {
      if (c.characterId !== id) continue
      c.characterId = null
      c.mode = 'chat'
    }
  }

  async function applyWorkspace(c: Conversation, workspaceId: string | null) {
    const w = settings.workspaceById(workspaceId)
    if (!w) {
      await update(c, { workspaceId: null })
      return
    }
    const provider = settings.providerById(w.providerId)
    await update(c, {
      workspaceId: w.id,
      systemPrompt: w.systemPrompt,
      params: { ...w.params },
      webSearch: w.webSearch,
      vision: w.vision,
      ...(provider && w.model ? { providerId: provider.id, model: w.model } : {}),
    })
  }

  async function addFolder(c: Conversation, path: string) {
    const project = projects.byId(c.projectId)
    if (project) await projects.setFolders(project, withFolder(projects.foldersOf(c), path))
    else if (c.agent) await update(c, { agent: { ...c.agent, root: path } })
  }

  async function makeProject(c: Conversation) {
    const folders = projects.foldersOf(c)
    const name = folderName(folders[0] ?? c.title)
    const project = { id: newId(), name, instructions: '', workspaceId: null, folders: [] }
    await projects.save(project)
    await projects.setFolders(project, folders)
    await setFlags(c, { projectId: project.id })
  }

  function removeProject(id: string) {
    for (const c of conversations.value) if (c.projectId === id) c.projectId = null
    return projects.remove(id)
  }

  function promptContext(c: Conversation): PromptContext {
    const project = projects.byId(c.projectId)
    return {
      conversation: { mode: c.mode, systemPrompt: settings.chatOptions(c).systemPrompt },
      character: characters.byId(c.characterId)?.card.data,
      persona: settings.personaById(c.personaId),
      ...(project ? { project: { ...project, files: projects.filesOf(project.id) } } : {}),
    }
  }

  async function requestOptions(c: Conversation) {
    if (!c.model) throw new Error('No model selected')
    const options = settings.chatOptions(c)
    return {
      model: c.model,
      options,
      endpoint: await settings.endpoint(c.providerId),
      context: promptContext(c),
      budget: promptBudget(options),
    }
  }

  async function generate(c: Conversation, message: Message, mode: 'new' | 'continue') {
    const list = messages.value[c.id] ?? []
    const history = list.slice(0, list.indexOf(message))
    if (mode === 'new') {
      message.variants.push({ content: '' })
      message.active = message.variants.length - 1
    }
    const variant = activeVariant(message)
    delete variant.error
    const controller = markRaw(new AbortController())
    running.value[c.id] = controller
    try {
      const { model, options, endpoint, context, budget } = await requestOptions(c)
      if (c.mode === 'agent') {
        await runMode({
          conversation: c,
          history,
          variant,
          endpoint,
          context,
          budget,
          compactAt: compactAt(options),
          signal: controller.signal,
          persist: (m = message) => saveMessage(c, m),
        })
        return
      }
      variant.startedAt = Date.now()
      const search = options.webSearch ? await settings.webSearchConfig() : null
      const tools = [
        ...(search ? [webSearchTool] : []),
        ...(c.mode === 'chat' ? [createFileTool] : []),
      ]
      const toolRounds = tools.length ? MAX_TOOL_ROUNDS : 0
      const firstRound = (variant.tools?.at(-1)?.round ?? -1) + 1
      for (let round = 0; round <= toolRounds; round++) {
        const offered = round < toolRounds
        let separator = round && variant.content ? '\n\n' : ''
        const body = {
          model,
          messages: buildMessages(context, history, variant, budget),
          ...options.params,
        }
        const earlier = variant.tools ?? []
        const calls: ToolStep[] = []
        const toStep = (call: Pick<ToolStep, 'id' | 'name' | 'args'>): ToolStep => ({
          ...call,
          id: call.id || newId(),
          round: firstRound + round,
          at: variant.content.length,
          reasoningAt: variant.reasoning?.length ?? 0,
        })
        const ask = (offeredTools?: ToolDef[]) =>
          streamChat(
            endpoint,
            { ...body, ...(offeredTools && { tools: offeredTools }) },
            controller.signal,
            (e) => {
              if (e.type === 'tool') {
                const { index, id, name, args } = e
                calls[index] = toStep({ id, name, args })
                variant.tools = [...earlier, ...calls.filter(Boolean)]
              } else if (e.type === 'content') {
                variant.content += separator + e.text
                separator = ''
              } else variant.reasoning = (variant.reasoning ?? '') + e.text
            },
          )
        const { toolCalls, usage } = await ask(offered ? tools : undefined).catch((e: unknown) => {
          if (!offered || !TOOLS_REFUSED.test(errorText(e))) throw e
          return ask()
        })
        if (usage) variant.usage = addUsage(variant.usage, usage)
        if (!toolCalls.length || round === toolRounds) break
        variant.tools = [
          ...earlier,
          ...toolCalls.map(({ id, function: { name, arguments: args } }) =>
            toStep({ id, name, args }),
          ),
        ]
        for (const step of variant.tools.slice(earlier.length)) {
          step.result = await runTool(step.name, step.args, search, controller.signal).catch(
            (e: unknown) => JSON.stringify({ error: errorText(e) }),
          )
        }
      }
    } catch (e) {
      if (!controller.signal.aborted) variant.error = errorText(e)
    } finally {
      if (variant.tools) variant.tools = variant.tools.filter((t) => t.result !== undefined)
      if (variant.startedAt !== undefined) {
        variant.elapsed = (variant.elapsed ?? 0) + Date.now() - variant.startedAt
        delete variant.startedAt
      }
      delete running.value[c.id]
      lastResult.value = { ok: !variant.error, at: Date.now() }
      c.updatedAt = Date.now()
      await saveMessage(c, message)
      if (persisted.has(c.id)) await saveConversation(c)
    }
  }

  async function compact(c: Conversation) {
    if (isRunning(c.id)) throw new Error('This chat is still replying')
    const controller = markRaw(new AbortController())
    running.value[c.id] = controller
    compacting.value.add(c.id)
    try {
      const { endpoint, context, budget } = await requestOptions(c)
      const history = await loadMessages(c.id)
      const persist = async (m?: Message) => {
        if (m) await saveMessage(c, m)
      }
      const { signal } = controller
      await compactHistory({ conversation: c, history, endpoint, context, budget, signal, persist })
    } catch (e) {
      if (!controller.signal.aborted) throw e
    } finally {
      compacting.value.delete(c.id)
      delete running.value[c.id]
    }
  }

  async function autoTitle(c: Conversation) {
    if (c.mode === 'roleplay' || c.title !== NEW_TITLE || !c.model) return
    const list = messages.value[c.id] ?? []
    const [first, reply] = list
    if (!first || !reply || activeVariant(reply).error) return
    try {
      const title = await completeChat(await settings.endpoint(c.providerId), {
        model: c.model,
        max_tokens: 48,
        messages: titlePrompt(activeVariant(first).content, activeVariant(reply).content),
      })
      const clean = cleanTitle(title)
      if (clean) await update(c, { title: clean })
    } catch (e) {
      console.warn('Title generation failed', e)
    }
  }

  async function send(c: Conversation, text: string, attachments: Attachment[] = []) {
    const list = await loadMessages(c.id)
    await ensurePersisted(c)
    list.push({
      id: newId(),
      role: 'user',
      variants: [{ content: text }],
      active: 0,
      ...(attachments.length ? { attachments } : {}),
    })
    const userMessage = list.at(-1)
    if (userMessage) await saveMessage(c, userMessage)
    list.push({ id: newId(), role: 'assistant', variants: [], active: 0 })
    const reply = list.at(-1)
    if (!reply) return
    await generate(c, reply, 'new')
    await autoTitle(c)
  }

  const findMessage = (c: Conversation, id: string) =>
    messages.value[c.id]?.find((m) => m.id === id)

  async function regenerate(c: Conversation, messageId: string) {
    const m = findMessage(c, messageId)
    if (m?.role === 'assistant' && !isRunning(c.id)) await generate(c, m, 'new')
  }

  async function continueReply(c: Conversation, messageId: string) {
    const m = findMessage(c, messageId)
    if (m?.role === 'assistant' && !isRunning(c.id)) await generate(c, m, 'continue')
  }

  async function swipe(c: Conversation, messageId: string, step: 1 | -1) {
    const m = findMessage(c, messageId)
    if (!m || isRunning(c.id)) return
    const next = m.active + step
    if (next >= m.variants.length) {
      await regenerate(c, messageId)
      return
    }
    if (next < 0) return
    m.active = next
    await saveMessage(c, m)
  }

  async function edit(c: Conversation, messageId: string, content: string) {
    const m = findMessage(c, messageId)
    if (!m) return
    const variant = activeVariant(m)
    if (!m.variants.length) m.variants.push(variant)
    variant.content = content
    for (const tool of variant.tools ?? []) delete tool.at
    await saveMessage(c, m)
  }

  async function removeMessage(c: Conversation, messageId: string) {
    const list = messages.value[c.id]
    if (!list) return
    messages.value[c.id] = list.filter((m) => m.id !== messageId)
    if (!persisted.has(c.id)) return
    if (c.agent) await saveSession(c.id, c.agent.mode)
    else await execute('DELETE FROM messages WHERE id = $1', [messageId])
  }

  async function revert(c: Conversation, messageId: string) {
    const m = findMessage(c, messageId)
    const run = m && activeVariant(m).run
    if (!m || !run || isRunning(c.id)) return
    await revertRun(c, run)
    await saveMessage(c, m)
  }

  function stop(id: string) {
    running.value[id]?.abort()
  }

  async function exportChat(c: Conversation): Promise<ExportedChat> {
    return { version: 1, conversation: { ...c }, messages: await loadMessages(c.id) }
  }

  async function importChat(chat: ImportedChat): Promise<Conversation> {
    const character =
      characters.byId(chat.characterId) ??
      characters.characters.find((x) => x.card.data.name === chat.characterName)
    const c = create(character ? { characterId: character.id } : {})
    c.title = chat.title || c.title
    c.systemPrompt = chat.systemPrompt
    c.params = chat.params
    c.createdAt = chat.createdAt ?? c.createdAt
    messages.value[c.id] = chat.messages
    await ensurePersisted(c)
    return c
  }

  async function setFlags(
    c: Conversation,
    patch: Pick<Partial<Conversation>, 'pinned' | 'archived' | 'projectId'>,
  ) {
    Object.assign(c, patch)
    if (persisted.has(c.id)) await saveConversation(c)
  }

  async function fork(c: Conversation, messageId: string): Promise<Conversation | undefined> {
    const list = await loadMessages(c.id)
    const end = list.findIndex((m) => m.id === messageId)
    if (end === -1) return undefined
    const now = Date.now()
    const copy: Conversation = {
      ...clone(c),
      id: newId(),
      pinned: false,
      archived: false,
      createdAt: now,
      updatedAt: now,
    }
    conversations.value.push(copy)
    messages.value[copy.id] = list.slice(0, end + 1).map((m) => ({ ...clone(m), id: newId() }))
    await ensurePersisted(copy)
    return copy
  }

  return {
    conversations,
    sorted,
    messages,
    byId,
    isRunning,
    busy,
    compacting,
    lastResult,
    load,
    loadMessages,
    create,
    update,
    remove,
    removeCharacter,
    addFolder,
    makeProject,
    removeProject,
    applyWorkspace,
    send,
    regenerate,
    continueReply,
    compact,
    swipe,
    edit,
    removeMessage,
    stop,
    revert,
    exportChat,
    searchMessages,
    importChat,
    setFlags,
    fork,
  }
})
