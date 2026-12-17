import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test'

import { execute } from '@/lib/db'

import { useChats } from './chats'
import { useSettings } from './settings'

vi.mock('@/lib/db', () => ({
  execute: vi.fn(async () => {}),
  select: vi.fn(async () => []),
  getSetting: vi.fn(async (_key: string, fallback: unknown) => fallback),
  setSetting: vi.fn(async () => {}),
}))
vi.mock('@/lib/secrets', () => ({
  getSecret: vi.fn(async () => null),
  setSecret: vi.fn(async () => {}),
  deleteSecret: vi.fn(async () => {}),
}))
vi.mock('@/lib/openai', () => ({
  streamChat: vi.fn(
    async (_ep: unknown, _body: unknown, _signal: unknown, onEvent: (e: object) => void) => {
      onEvent({ type: 'content', text: 'Hello!' })
      return { toolCalls: [], finishReason: 'stop' }
    },
  ),
  completeChat: vi.fn(async () => 'A title'),
  listModels: vi.fn(async () => []),
}))

describe('chats store', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.mocked(execute).mockClear()
    useSettings().providers = [
      { id: 'p', name: 'P', baseUrl: 'http://x', headers: {}, models: ['m'] },
    ]
  })

  it('never writes private chats to disk', async () => {
    const chats = useChats()
    const c = chats.create({ private: true })
    await chats.send(c, 'hi')
    const [user, reply] = chats.messages[c.id] ?? []
    expect(user?.variants[0]?.content).toBe('hi')
    expect(reply?.variants[0]?.content).toBe('Hello!')
    expect(c.title).toBe('A title')
    expect(execute).not.toHaveBeenCalled()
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
})
