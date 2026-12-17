import { defineStore } from 'pinia'
import { computed, markRaw, ref } from 'vue'

import { execute, select } from '@/lib/db'
import { errorText } from '@/lib/notify'
import { completeChat, streamChat } from '@/lib/openai'
import { buildMessages, greetings, type PromptContext } from '@/lib/prompt'
import { runTool, webSearchTool } from '@/lib/tools'
import {
  activeVariant,
  newId,
  type Attachment,
  type ChatMode,
  type Conversation,
  type Message,
  type Params,
} from '@/lib/types'

import { useCharacters } from './characters'
import { useSettings } from './settings'

const MAX_TOOL_ROUNDS = 3
const NEW_TITLE = 'New chat'

interface ConversationRow {
  id: string
  title: string
  mode: ChatMode
  provider_id: string | null
  model: string | null
  system_prompt: string
  params_json: string
  web_search: number
  character_id: string | null
  persona_id: string | null
  created_at: number
  updated_at: number
}

export interface ExportedChat {
  version: 1
  conversation: Conversation
  messages: Message[]
}

async function saveConversation(c: Conversation) {
  if (c.private) return
  await execute(
    `INSERT INTO conversations (id, title, mode, provider_id, model, system_prompt, params_json,
       web_search, character_id, persona_id, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
     ON CONFLICT(id) DO UPDATE SET title = excluded.title, provider_id = excluded.provider_id,
       model = excluded.model, system_prompt = excluded.system_prompt,
       params_json = excluded.params_json, web_search = excluded.web_search,
       persona_id = excluded.persona_id, updated_at = excluded.updated_at`,
    [
      c.id,
      c.title,
      c.mode,
      c.providerId,
      c.model,
      c.systemPrompt,
      JSON.stringify(c.params),
      c.webSearch ? 1 : 0,
      c.characterId,
      c.personaId,
      c.createdAt,
      c.updatedAt,
    ],
  )
}

export const useChats = defineStore('chats', () => {
  const settings = useSettings()
  const characters = useCharacters()

  const conversations = ref<Conversation[]>([])
  const messages = ref<Record<string, Message[]>>({})
  const running = ref<Record<string, AbortController>>({})
  const persisted = new Set<string>()

  const sorted = computed(() => conversations.value.toSorted((a, b) => b.updatedAt - a.updatedAt))
  const byId = (id: string) => conversations.value.find((c) => c.id === id)
  const isRunning = (id: string) => id in running.value
  const busy = computed(() => Object.keys(running.value).length > 0)
  const lastResult = ref<{ ok: boolean; at: number }>()

  async function load() {
    const rows = await select<ConversationRow>('SELECT * FROM conversations')
    for (const r of rows) persisted.add(r.id)
    conversations.value = rows.map((r) => ({
      id: r.id,
      title: r.title,
      mode: r.mode,
      providerId: r.provider_id,
      model: r.model,
      systemPrompt: r.system_prompt,
      params: JSON.parse(r.params_json) as Params,
      webSearch: r.web_search === 1,
      characterId: r.character_id,
      personaId: r.persona_id,
      private: false,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }))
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
    messages.value[id] = rows.map((r) => JSON.parse(r.data_json) as Message)
    return messages.value[id]
  }

  async function saveMessage(c: Conversation, m: Message) {
    if (c.private || !persisted.has(c.id)) return
    await execute(
      `INSERT INTO messages (id, conversation_id, idx, data_json)
       VALUES ($1, $2, (SELECT COALESCE(MAX(idx), -1) + 1 FROM messages WHERE conversation_id = $2), $3)
       ON CONFLICT(id) DO UPDATE SET data_json = excluded.data_json`,
      [m.id, c.id, JSON.stringify(m)],
    )
  }

  /** New chats are written to disk only once they get their first message. */
  async function ensurePersisted(c: Conversation) {
    if (c.private || persisted.has(c.id)) return
    await saveConversation(c)
    persisted.add(c.id)
    for (const m of messages.value[c.id] ?? []) await saveMessage(c, m)
  }

  async function update(c: Conversation, patch: Partial<Conversation>) {
    Object.assign(c, patch, { updatedAt: Date.now() })
    if (persisted.has(c.id)) await saveConversation(c)
  }

  function create(options: { mode?: ChatMode; characterId?: string; private?: boolean } = {}) {
    const provider = settings.defaultProvider
    const model =
      provider && provider.id === settings.prefs.defaultProviderId && settings.prefs.defaultModel
        ? settings.prefs.defaultModel
        : (provider?.models[0] ?? null)
    const character = characters.byId(options.characterId ?? null)
    const persona = settings.personaById(settings.prefs.defaultPersonaId)
    const now = Date.now()
    const c: Conversation = {
      id: newId(),
      title: character?.card.data.name ?? NEW_TITLE,
      mode: character ? 'roleplay' : (options.mode ?? 'chat'),
      providerId: provider?.id ?? null,
      model,
      systemPrompt: '',
      params: {},
      webSearch: false,
      characterId: character?.id ?? null,
      personaId: persona?.id ?? null,
      private: options.private ?? false,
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
    conversations.value = conversations.value.filter((c) => c.id !== id)
    delete messages.value[id]
    if (!persisted.delete(id)) return
    await execute('DELETE FROM messages WHERE conversation_id = $1', [id])
    await execute('DELETE FROM conversations WHERE id = $1', [id])
  }

  function promptContext(c: Conversation): PromptContext {
    return {
      conversation: c,
      character: characters.byId(c.characterId)?.card.data,
      persona: settings.personaById(c.personaId),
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
      if (!c.model) throw new Error('No model selected')
      const ep = await settings.endpoint(c.providerId)
      const ctx = promptContext(c)
      const search = c.webSearch ? await settings.webSearchConfig() : null
      const toolRounds = search ? MAX_TOOL_ROUNDS : 0
      for (let round = 0; round <= toolRounds; round++) {
        const tools = round < toolRounds ? { tools: [webSearchTool] } : {}
        const body = {
          model: c.model,
          messages: buildMessages(ctx, history, variant),
          ...c.params,
          ...tools,
        }
        const { toolCalls } = await streamChat(ep, body, controller.signal, (e) => {
          if (e.type === 'content') variant.content += e.text
          else variant.reasoning = (variant.reasoning ?? '') + e.text
        })
        if (!toolCalls.length || round === toolRounds) break
        variant.tools ??= []
        for (const call of toolCalls) {
          variant.tools.push({
            id: call.id || newId(),
            name: call.function.name,
            args: call.function.arguments,
            round,
          })
          const step = variant.tools.at(-1)
          if (!step) continue
          step.result = await runTool(step.name, step.args, search, controller.signal).catch(
            (e: unknown) => JSON.stringify({ error: errorText(e) }),
          )
        }
      }
    } catch (e) {
      if (!controller.signal.aborted) variant.error = errorText(e)
    } finally {
      delete running.value[c.id]
      lastResult.value = { ok: !variant.error, at: Date.now() }
      c.updatedAt = Date.now()
      await saveMessage(c, message)
      if (persisted.has(c.id)) await saveConversation(c)
    }
  }

  async function autoTitle(c: Conversation) {
    if (c.mode !== 'chat' || c.title !== NEW_TITLE || !c.model) return
    const list = messages.value[c.id] ?? []
    const [first, reply] = list
    if (!first || !reply || activeVariant(reply).error) return
    try {
      const title = await completeChat(await settings.endpoint(c.providerId), {
        model: c.model,
        max_tokens: 24,
        messages: [
          {
            role: 'system',
            content:
              'Write a 3-6 word title for this conversation. Reply with the title only, no quotes.',
          },
          { role: 'user', content: activeVariant(first).content.slice(0, 2000) },
          { role: 'assistant', content: activeVariant(reply).content.slice(0, 2000) },
        ],
      })
      const clean = title.replace(/^["'\s]+|["'\s.]+$/g, '').slice(0, 80)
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
    if (next >= m.variants.length) return regenerate(c, messageId)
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
    await saveMessage(c, m)
  }

  async function removeMessage(c: Conversation, messageId: string) {
    const list = messages.value[c.id]
    if (!list) return
    messages.value[c.id] = list.filter((m) => m.id !== messageId)
    if (persisted.has(c.id)) await execute('DELETE FROM messages WHERE id = $1', [messageId])
  }

  function stop(id: string) {
    running.value[id]?.abort()
  }

  async function exportChat(c: Conversation): Promise<ExportedChat> {
    return { version: 1, conversation: { ...c }, messages: await loadMessages(c.id) }
  }

  async function importChat(data: ExportedChat) {
    if (data.version !== 1 || !Array.isArray(data.messages))
      throw new Error('Unsupported chat file')
    const c: Conversation = {
      ...data.conversation,
      id: newId(),
      private: false,
      updatedAt: Date.now(),
    }
    conversations.value.push(c)
    messages.value[c.id] = data.messages.map((m) => ({ ...m, id: newId() }))
    await ensurePersisted(c)
    return c
  }

  return {
    conversations,
    sorted,
    messages,
    byId,
    isRunning,
    busy,
    lastResult,
    load,
    loadMessages,
    create,
    update,
    remove,
    send,
    regenerate,
    continueReply,
    swipe,
    edit,
    removeMessage,
    stop,
    exportChat,
    importChat,
  }
})
