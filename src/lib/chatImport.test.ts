import { describe, expect, it } from 'vite-plus/test'

import { parseChatFile } from './chatImport'

describe('parseChatFile', () => {
  it('reads a SimpleLLM export and drops invalid entries', () => {
    const chat = parseChatFile(
      'a.json',
      JSON.stringify({
        version: 1,
        conversation: {
          title: 'Hi',
          systemPrompt: 'sys',
          params: { temperature: 0.5, bogus: 1, reasoning_effort: 'high' },
          characterId: 'k',
          createdAt: 5,
        },
        messages: [
          {
            id: 'x',
            role: 'user',
            variants: [{ content: 'q' }],
            active: 0,
            attachments: [
              { name: 'a', dataUrl: 'data:image/png;base64,AA' },
              { name: 'b', dataUrl: 'https://evil' },
              { name: 'c.md', text: 'doc' },
            ],
          },
          { role: 'assistant', variants: [{ content: 'a1' }, { content: 'a2' }], active: 9 },
          { role: 'system', variants: [{ content: 'nope' }] },
        ],
      }),
    )
    expect(chat).toMatchObject({
      title: 'Hi',
      characterId: 'k',
      systemPrompt: 'sys',
      params: { temperature: 0.5, reasoning_effort: 'high' },
      createdAt: 5,
    })
    expect(chat.messages).toHaveLength(2)
    expect(chat.messages[0]?.id).not.toBe('x')
    const odd = {
      version: 1,
      conversation: { params: { reasoning_effort: 'huge' } },
      messages: [{ role: 'user', variants: [{ content: 'q' }] }],
    }
    expect(parseChatFile('b.json', JSON.stringify(odd)).params).toEqual({})
    expect(chat.messages[0]?.attachments).toEqual([
      { name: 'a', dataUrl: 'data:image/png;base64,AA' },
      { name: 'c.md', text: 'doc' },
    ])
    expect(chat.messages[1]).toMatchObject({ role: 'assistant', active: 1 })
  })

  it('reads a SillyTavern jsonl chat with swipes', () => {
    const lines = [
      { user_name: 'Lee', character_name: 'Kai', create_date: '2024-01-02T03:04:05Z' },
      { name: 'Kai', is_user: false, mes: 'hey', swipes: ['hey', 'yo'], swipe_id: 0 },
      { name: 'Lee', is_user: true, mes: 'hi' },
      { name: 'System', is_system: true, mes: 'note' },
    ]
    const chat = parseChatFile('kai.jsonl', lines.map((l) => JSON.stringify(l)).join('\n'))
    expect(chat.title).toBe('Kai')
    expect(chat.characterName).toBe('Kai')
    expect(chat.createdAt).toBe(Date.parse('2024-01-02T03:04:05Z'))
    expect(chat.messages.map((m) => [m.role, m.variants.map((v) => v.content)])).toEqual([
      ['assistant', ['hey', 'yo']],
      ['user', ['hi']],
    ])
  })

  it('rejects files without messages', () => {
    expect(() => parseChatFile('x.json', '{"version":1,"messages":[]}')).toThrow('No messages')
  })
})
