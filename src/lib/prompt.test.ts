import { describe, expect, it } from 'vite-plus/test'

import { normalizeCard } from './cards/card'
import { buildMessages, greetings } from './prompt'
import type { Conversation, Message } from './types'

const conversation = (patch: Partial<Conversation> = {}): Conversation => ({
  id: 'c',
  title: 't',
  mode: 'chat',
  providerId: 'p',
  model: 'm',
  systemPrompt: '',
  params: {},
  webSearch: false,
  characterId: null,
  personaId: null,
  private: false,
  pinned: false,
  archived: false,
  workspaceId: null,
  projectId: null,
  createdAt: 0,
  updatedAt: 0,
  ...patch,
})

const msg = (role: Message['role'], content: string, extra: Partial<Message> = {}): Message => ({
  id: content,
  role,
  variants: [{ content }],
  active: 0,
  ...extra,
})

describe('buildMessages', () => {
  it('builds a plain chat with images and tool rounds', () => {
    const history: Message[] = [
      msg('user', 'look', { attachments: [{ name: 'a.png', dataUrl: 'data:x' }] }),
      {
        id: 'a',
        role: 'assistant',
        active: 1,
        variants: [
          { content: 'old' },
          {
            content: 'answer',
            tools: [{ id: 't1', name: 'web_search', args: '{}', round: 0, result: '[]' }],
          },
        ],
      },
    ]
    expect(buildMessages({ conversation: conversation({ systemPrompt: 'sys' }) }, history)).toEqual(
      [
        { role: 'system', content: 'sys' },
        {
          role: 'user',
          content: [
            { type: 'text', text: 'look' },
            { type: 'image_url', image_url: { url: 'data:x' } },
          ],
        },
        {
          role: 'assistant',
          content: null,
          tool_calls: [
            { id: 't1', type: 'function', function: { name: 'web_search', arguments: '{}' } },
          ],
        },
        { role: 'tool', tool_call_id: 't1', content: '[]' },
        { role: 'assistant', content: 'answer' },
      ],
    )
  })

  it('builds roleplay prompts with card, persona, lore and post-history', () => {
    const card = normalizeCard({
      name: 'Kai',
      description: '{{char}} likes {{user}}',
      mes_example: '<START>\n{{char}}: yo',
      post_history_instructions: 'Stay as {{char}}',
      character_book: { entries: [{ keys: ['sword'], content: 'The sword is old' }] },
    }).data
    const out = buildMessages(
      {
        conversation: conversation({ mode: 'roleplay' }),
        character: card,
        persona: { id: 'p', name: 'Lee', description: 'A traveler' },
      },
      [msg('user', 'grab the sword')],
    )
    const system = out[0]
    expect(system?.role).toBe('system')
    expect(system?.content).toContain('Kai likes Lee')
    expect(system?.content).toContain("Lee's description:\nA traveler")
    expect(system?.content).toContain('The sword is old')
    expect(system?.content).toContain('---\nKai: yo')
    expect(out.at(-1)).toEqual({ role: 'system', content: 'Stay as Kai' })
  })

  it('drops the oldest history to fit the budget but keeps the newest message', () => {
    const long = 'x'.repeat(400)
    const history = [msg('user', `a${long}`), msg('assistant', `b${long}`), msg('user', 'c')]
    const ctx = { conversation: conversation({ systemPrompt: 'sys' }) }
    expect(buildMessages(ctx, history, undefined, 120).map((m) => m.content)).toEqual([
      'sys',
      `b${long}`,
      'c',
    ])
    expect(buildMessages(ctx, history, undefined, 1).map((m) => m.content)).toEqual(['sys', 'c'])
    expect(buildMessages(ctx, history)).toHaveLength(4)
  })

  it('adds project instructions, project files and document attachments', () => {
    const out = buildMessages(
      {
        conversation: conversation({ systemPrompt: 'sys' }),
        project: {
          id: 'pr',
          name: 'P',
          instructions: 'Be brief',
          workspaceId: null,
          files: [{ name: 'notes.md', content: 'fact' }],
        },
      },
      [msg('user', 'summarize', { attachments: [{ name: 'a.ts', text: 'code' }] })],
    )
    expect(out).toEqual([
      { role: 'system', content: 'Be brief\n\n<file name="notes.md">\nfact\n</file>\n\nsys' },
      { role: 'user', content: '<file name="a.ts">\ncode\n</file>\n\nsummarize' },
    ])
  })

  it('lists greetings with macros applied', () => {
    const card = normalizeCard({
      name: 'Kai',
      first_mes: 'Hi {{user}}',
      alternate_greetings: ['Yo <USER>'],
    }).data
    expect(greetings(card, undefined)).toEqual(['Hi User', 'Yo User'])
  })
})
