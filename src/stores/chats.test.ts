import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test'

import { emptyCard } from '@/lib/cards/card'
import { execute, select } from '@/lib/db'
import { search } from '@/lib/firecrawl'
import { listModels, streamChat } from '@/lib/openai'
import { createFileTool } from '@/lib/tools'
import { providerModelIds, unsetOptions, type ChatOptions } from '@/lib/types'
import { pluginData, pluginFiles } from '@/plugins/host/testData'

import { useCharacters } from './characters'
import { useChats } from './chats'
import { useSettings } from './settings'

vi.mock('@/lib/db', () => ({
  execute: vi.fn(async () => {}),
  select: vi.fn(async () => []),
  getSetting: vi.fn(async (_key: string, fallback: unknown) => fallback),
  setSetting: vi.fn(async () => {}),
}))
vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(async (cmd: string, args: object) => pluginData(cmd, args) ?? null),
  Channel: vi.fn(),
}))
vi.mock('@/lib/secrets', () => ({
  getSecret: vi.fn(async () => null),
  setSecret: vi.fn(async () => {}),
  deleteSecret: vi.fn(async () => {}),
}))
vi.mock('@/lib/firecrawl', () => ({
  search: vi.fn(async () => []),
}))
vi.mock('@/lib/openai', () => ({
  streamChat: vi.fn(
    async (_ep: unknown, _body: unknown, _signal: unknown, onEvent: (e: object) => void) => {
      onEvent({ type: 'content', text: 'Hello!' })
      return { toolCalls: [], finishReason: 'stop', usage: { prompt: 5, completion: 2 } }
    },
  ),
  completeChat: vi.fn(async () => 'A title'),
  listModels: vi.fn(async () => ({ models: [], contextLimits: {} })),
}))

const message = (id: string, content: string) =>
  JSON.stringify({ id, role: 'user', variants: [{ content }], active: 0 })

function savedOptions() {
  const call = vi.mocked(execute).mock.calls.findLast(([q]) => q.includes('INTO conversations'))
  return [7, 16, 17, 18].map((i) => call?.[1]?.[i])
}

describe('chats store', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.mocked(execute).mockClear()
    useSettings().providers = [
      {
        id: 'p',
        name: 'P',
        baseUrl: 'http://x',
        headers: {},
        models: ['m'],
        contextLimits: {},
        modelId: null,
        defaults: unsetOptions(),
      },
    ]
  })

  it('never writes private chats to disk', async () => {
    const chats = useChats()
    const c = chats.create({ private: true })
    await chats.send(c, 'hi')
    const [user, reply] = chats.messages[c.id] ?? []
    expect(user?.variants[0]?.content).toBe('hi')
    expect(reply?.variants[0]?.content).toBe('Hello!')
    expect(reply?.variants[0]?.usage).toEqual({ prompt: 5, completion: 2 })
    expect(c.title).toBe('A title')
    expect(execute).not.toHaveBeenCalled()
  })

  it('lists a chat once it has a message, and keeps a saved one that was emptied', async () => {
    const chats = useChats()
    const c = chats.create()
    const hidden = chats.create({ private: true })
    expect(chats.sorted).toEqual([])
    await chats.send(c, 'hi')
    await chats.send(hidden, 'hi')
    expect(chats.sorted.map((s) => s.id).toSorted()).toEqual([c.id, hidden.id].toSorted())
    for (const m of chats.messages[c.id] ?? []) await chats.removeMessage(c, m.id)
    expect(chats.sorted.map((s) => s.id)).toContain(c.id)
  })

  it('persists normal chats on first message', async () => {
    const chats = useChats()
    const c = chats.create()
    expect(execute).not.toHaveBeenCalled()
    await chats.send(c, 'hi')
    const sql = vi.mocked(execute).mock.calls.map(([q]) => q)
    expect(sql.some((q) => q.includes('INSERT INTO conversations'))).toBe(true)
    expect(sql.filter((q) => q.includes('INSERT INTO messages')).length).toBeGreaterThanOrEqual(2)
  })

  it('keeps plugin chats in session files and moves older ones out of the database', async () => {
    const file = 'simplellm.agent/sessions/c1.jsonl'
    pluginFiles.set(file, `${message('m1', 'old')}\n${message('m2', 'two')}\n`)
    const chat = { id: 'c1', title: 'T', mode: 'agent', agent_mode: 'agent', params_json: '{}' }
    vi.mocked(select).mockImplementation(async (sql: string) => {
      if (sql.includes('FROM conversations')) return [chat]
      const saved = [message('m1', 'new'), message('m3', 'three')]
      return sql.includes('FROM messages') ? saved.map((data_json) => ({ data_json })) : []
    })
    const texts = () =>
      (pluginFiles.get(file) ?? '')
        .split('\n')
        .filter(Boolean)
        .map((l) => (JSON.parse(l) as { variants: { content: string }[] }).variants[0]?.content)

    const chats = useChats()
    await chats.load()
    const c = chats.byId('c1')
    if (!c) throw new Error('Not loaded')
    await chats.loadMessages('c1')
    vi.mocked(select).mockResolvedValue([])
    expect(texts()).toEqual(['new', 'two', 'three'])
    expect(execute).toHaveBeenCalledExactlyOnceWith(
      'DELETE FROM messages WHERE conversation_id = $1',
      ['c1'],
    )

    await chats.send(c, 'four')
    await chats.removeMessage(c, 'm2')
    expect(texts()).toEqual(['new', 'three', 'four', ''])
    const copy = await chats.fork(c, 'm3')
    expect(pluginFiles.has(`simplellm.agent/sessions/${copy?.id}.jsonl`)).toBe(true)
    expect(vi.mocked(execute).mock.calls.some(([q]) => q.includes('INTO messages'))).toBe(false)
    await chats.remove('c1')
    expect(pluginFiles.has(file)).toBe(false)
  })

  it('uses a saved model ID even when model discovery fails or returns other models', async () => {
    const settings = useSettings()
    const provider = await settings.saveProvider({
      id: 'p',
      name: 'TokenRouter',
      baseUrl: 'https://api.tokenrouter.com/v1',
      headers: {},
      models: [],
      contextLimits: {},
      modelId: 'vendor/manual',
      defaults: unsetOptions(),
    })
    const chats = useChats()
    vi.mocked(listModels).mockRejectedValueOnce(new Error('HTTP 403'))
    await expect(settings.refreshModels(provider.id)).rejects.toThrow('HTTP 403')
    expect(chats.create().model).toBe('vendor/manual')

    vi.mocked(listModels).mockResolvedValueOnce({
      models: ['vendor/discovered', 'vendor/manual'],
      contextLimits: { 'vendor/manual': 200_000 },
    })
    await settings.refreshModels(provider.id)
    expect(providerModelIds(provider)).toEqual(['vendor/manual', 'vendor/discovered'])
    expect(provider.contextLimits).toEqual({ 'vendor/manual': 200_000 })
    expect(chats.create().model).toBe('vendor/manual')
  })

  it('detaches private and unsaved chats when their character is deleted', async () => {
    const character = await useCharacters().save({ id: 'c', card: emptyCard(), avatar: null })
    const chats = useChats()
    const draft = chats.create({ characterId: character.id })
    const privateChat = chats.create({ characterId: character.id, private: true })
    expect(draft.mode).toBe('roleplay')
    expect(privateChat.mode).toBe('roleplay')

    vi.mocked(execute).mockClear()
    await chats.removeCharacter(character.id)

    expect(draft).toMatchObject({ mode: 'chat', characterId: null })
    expect(privateChat).toMatchObject({ mode: 'chat', characterId: null, private: true })
    expect(execute).toHaveBeenCalledExactlyOnceWith('DELETE FROM characters WHERE id = $1', [
      character.id,
    ])
  })

  it('copies a workspace into new chats', () => {
    const settings = useSettings()
    settings.workspaces = [
      {
        id: 'w',
        name: 'Coder',
        providerId: 'p',
        model: 'coder-model',
        systemPrompt: 'Write code',
        params: { temperature: 0.2 },
        webSearch: true,
        vision: false,
      },
    ]
    const c = useChats().create({ workspaceId: 'w' })
    expect(c).toMatchObject({
      workspaceId: 'w',
      providerId: 'p',
      model: 'coder-model',
      systemPrompt: 'Write code',
      params: { temperature: 0.2 },
      webSearch: true,
      vision: false,
    })
    expect(c.params).not.toBe(settings.workspaces[0]?.params)
  })

  it('forks a chat up to the chosen message', async () => {
    const chats = useChats()
    const c = chats.create()
    await chats.send(c, 'one')
    await chats.send(c, 'two')
    const [first, firstReply] = chats.messages[c.id] ?? []
    const copy = await chats.fork(c, firstReply?.id ?? '')
    const copied = chats.messages[copy?.id ?? ''] ?? []
    expect(copied.map((m) => m.variants[0]?.content)).toEqual(['one', 'Hello!'])
    expect(copied[0]?.id).not.toBe(first?.id)
    expect(copy?.id).not.toBe(c.id)
  })

  it('offers web search in new chats, but not in roleplay', () => {
    const chats = useChats()
    useCharacters().characters = [{ id: 'k', card: emptyCard() }]
    const { chatOptions } = useSettings()
    expect(chatOptions(chats.create()).webSearch).toBe(true)
    expect(chatOptions(chats.create({ characterId: 'k' })).webSearch).toBe(false)
  })

  it("uses the chat's own options, then its provider's, then the model's, then the app's", async () => {
    const settings = useSettings()
    const chats = useChats()
    const c = chats.create({ private: true })
    const app = {
      systemPrompt: '',
      params: {},
      contextTokens: 32_768,
      compactTokens: 400_000,
      webSearch: true,
      vision: true,
    }
    expect(settings.chatOptions(c)).toEqual(app)

    const defaults: ChatOptions = {
      systemPrompt: 'Be brief',
      params: { temperature: 0.2, top_p: 0.5 },
      contextTokens: 8192,
      compactTokens: 300_000,
      webSearch: false,
      vision: false,
    }
    const [provider] = settings.providers
    if (!provider) throw new Error('No provider')
    provider.contextLimits = { m: 1_000_000 }
    expect(settings.chatOptions(c)).toEqual({ ...app, contextTokens: 1_000_000 })
    expect(settings.chatOptions({ ...c, model: 'other' })).toEqual(app)
    provider.defaults = defaults
    expect(settings.chatOptions(c)).toEqual(defaults)

    const own: ChatOptions = {
      systemPrompt: 'Be long',
      params: { temperature: 0 },
      contextTokens: 2048,
      compactTokens: 200_000,
      webSearch: true,
      vision: true,
    }
    await chats.update(c, own)
    expect(settings.chatOptions(c)).toEqual({ ...own, params: { temperature: 0, top_p: 0.5 } })

    await chats.update(c, unsetOptions())
    vi.mocked(streamChat).mockClear()
    await chats.send(c, 'hi')
    expect(vi.mocked(streamChat).mock.calls[0]?.[1]).toEqual({
      model: 'm',
      tools: [createFileTool],
      messages: [
        { role: 'system', content: 'Be brief' },
        { role: 'user', content: 'hi' },
      ],
      temperature: 0.2,
      top_p: 0.5,
    })
  })

  it('saves unset options as NULL and explicit ones as values', async () => {
    const chats = useChats()
    const c = chats.create()
    await chats.send(c, 'hi')
    expect(savedOptions()).toEqual([null, null, null, null])
    await chats.update(c, {
      webSearch: false,
      contextTokens: 4096,
      vision: true,
      compactTokens: 200_000,
    })
    expect(savedOptions()).toEqual([0, 4096, 1, 200_000])
  })

  it('answers without search when the model cannot use tools', async () => {
    const stream = vi.mocked(streamChat)
    stream.mockClear()
    vi.spyOn(useSettings(), 'webSearchConfig').mockResolvedValue({ provider: 'keyless' })
    const refuse = (reason: string) => stream.mockRejectedValueOnce(new Error(reason))
    const chats = useChats()
    const c = chats.create({ private: true })

    refuse('POST /chat/completions returned HTTP 400: m does not support tools')
    await chats.send(c, 'hi')
    expect(stream.mock.calls.map(([, body]) => 'tools' in body)).toEqual([true, false])
    expect(chats.messages[c.id]?.at(-1)?.variants[0]?.content).toBe('Hello!')

    stream.mockClear()
    refuse('POST /chat/completions returned HTTP 500: tools param requires --jinja flag')
    await chats.send(c, 'more')
    expect(stream.mock.calls.map(([, body]) => 'tools' in body)).toEqual([true, false])

    refuse('POST /chat/completions returned HTTP 401: Bad key')
    await chats.send(c, 'again')
    expect(chats.messages[c.id]?.at(-1)?.variants[0]?.error).toContain('Bad key')
  })

  it('stops after three search rounds even if the provider keeps requesting tools', async () => {
    const stream = vi.mocked(streamChat)
    stream.mockClear()
    vi.spyOn(useSettings(), 'webSearchConfig').mockResolvedValue({
      provider: 'firecrawl',
      baseUrl: 'http://search',
      apiKey: 'key',
    })
    stream.mockImplementation(async () => {
      expect(stream.mock.calls.length).toBeLessThanOrEqual(4)
      return {
        toolCalls: [
          {
            id: 'search',
            type: 'function',
            function: { name: 'web_search', arguments: '{"query":"hi"}' },
          },
        ],
        finishReason: 'tool_calls',
        usage: null,
      }
    })

    try {
      const chats = useChats()
      const c = chats.create({ private: true })
      await chats.send(c, 'hi')

      expect(stream).toHaveBeenCalledTimes(4)
      expect(stream.mock.calls.map(([, body]) => 'tools' in body)).toEqual([
        true,
        true,
        true,
        false,
      ])
      expect(search).toHaveBeenCalledTimes(3)
      expect(chats.isRunning(c.id)).toBe(false)
      expect(chats.lastResult?.ok).toBe(true)
    } finally {
      stream.mockReset()
    }
  })

  it('attaches a created file and shows the model its reply in order', async () => {
    const stream = vi.mocked(streamChat)
    const args = '{"name":"data.json","content":{"a":1}}'
    stream.mockImplementationOnce(async (_ep, _body, _signal, onEvent) => {
      onEvent({ type: 'content', text: 'Here it is.' })
      return {
        toolCalls: [
          { id: 'f', type: 'function', function: { name: 'create_file', arguments: args } },
        ],
        finishReason: 'tool_calls',
        usage: null,
      }
    })
    stream.mockImplementationOnce(async (_ep, _body, _signal, onEvent) => {
      onEvent({ type: 'content', text: 'Done.' })
      return { toolCalls: [], finishReason: 'stop', usage: null }
    })
    const chats = useChats()
    const c = chats.create({ private: true })
    c.webSearch = false
    await chats.send(c, 'give me json')

    const variant = chats.messages[c.id]?.[1]?.variants[0]
    expect(variant?.content).toBe('Here it is.\n\nDone.')
    expect(variant?.tools).toMatchObject([
      { name: 'create_file', result: '{"created":"data.json"}' },
    ])
    expect(stream.mock.lastCall?.[1].messages.slice(-2)).toMatchObject([
      { role: 'assistant', content: 'Here it is.', tool_calls: [{ id: 'f' }] },
      { role: 'tool', tool_call_id: 'f' },
    ])
  })

  it('shows a file while it is written and drops it when the reply is stopped', async () => {
    const stream = vi.mocked(streamChat)
    const chats = useChats()
    const c = chats.create({ private: true })
    const variant = () => chats.messages[c.id]?.[1]?.variants[0]
    stream.mockImplementationOnce(async (_ep, _body, _signal, onEvent) => {
      onEvent({ type: 'content', text: 'Sure.' })
      const call = { type: 'tool', index: 0, id: 'f', name: 'create_file' } as const
      onEvent({ ...call, args: '{"name":' })
      onEvent({ ...call, args: '{"name":"a.csv"' })
      expect(variant()?.tools).toMatchObject([{ id: 'f', args: '{"name":"a.csv"', at: 5 }])
      chats.stop(c.id)
      throw new Error('aborted')
    })
    await chats.send(c, 'csv please')
    expect(variant()).toMatchObject({ content: 'Sure.', tools: [] })
    expect(variant()?.error).toBeUndefined()
  })
})
