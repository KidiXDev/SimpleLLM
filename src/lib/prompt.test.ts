import { describe, expect, it } from 'vite-plus/test'

import { normalizeCard } from './cards/card'
import {
  AUTO_COMPACT_TOKENS,
  buildMessages,
  compactAt,
  DEFAULT_CHAT_PROMPT,
  fitToolResults,
  greetings,
} from './prompt'
import { unsetOptions, type Conversation, type Message, type Params } from './types'

const conversation = (patch: Partial<Conversation> = {}): Conversation => ({
  id: 'c',
  title: 't',
  mode: 'chat',
  providerId: 'p',
  model: 'm',
  ...unsetOptions(),
  characterId: null,
  personaId: null,
  private: false,
  pinned: false,
  archived: false,
  workspaceId: null,
  projectId: null,
  agent: null,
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

const at = (contextTokens: number, compactTokens = AUTO_COMPACT_TOKENS, params: Params = {}) =>
  compactAt({ contextTokens, compactTokens, params })

describe('compactAt', () => {
  it('is 400k by default, or 90% of a smaller limit', () => {
    expect(at(1_000_000)).toBe(400_000)
    expect(at(200_000)).toBe(180_000)
  })

  it('is what the user chose, up to 90% of the limit', () => {
    expect(at(1_000_000, 600_000)).toBe(600_000)
    expect(at(1_000_000, 100_000)).toBe(100_000)
    expect(at(200_000, 600_000)).toBe(180_000)
  })

  it('leaves room for the reply', () => {
    expect(at(32_000, undefined, { max_tokens: 12_000 })).toBe(20_000)
  })
})

const emptyChat = (own: Partial<Conversation>) =>
  buildMessages({ conversation: conversation(own) }, []).map((m) => m.content)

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

  it('uses the default prompt only in chats without their own', () => {
    expect(emptyChat({})).toEqual([DEFAULT_CHAT_PROMPT])
    expect(emptyChat({ systemPrompt: 'sys' })).toEqual(['sys'])
    expect(emptyChat({ mode: 'agent' })).toEqual([])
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
          folders: [],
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

const agentRun = (results: string[]) => ({
  permission: 'auto' as const,
  status: 'done' as const,
  items: [
    { id: 'r', turn: 0, type: 'reasoning' as const, text: 'hmm' },
    { id: 't0', turn: 0, type: 'text' as const, text: 'Looking.' },
    ...results.map((result, i) => ({
      id: `c${i}`,
      turn: i,
      type: 'tool' as const,
      name: 'read_file',
      args: '{}',
      effect: 'read' as const,
      status: 'done' as const,
      result,
    })),
    { id: 'end', turn: results.length, type: 'text' as const, text: 'Done.' },
  ],
})

describe('agent runs in prompts', () => {
  it('replays each turn as text plus tool calls, without reasoning', () => {
    const history: Message[] = [
      { id: 'u', role: 'user', variants: [{ content: 'go' }], active: 0 },
      {
        id: 'a',
        role: 'assistant',
        variants: [{ content: 'Done.', run: agentRun(['A', 'B']) }],
        active: 0,
      },
    ]
    const out = buildMessages({ conversation: conversation({ mode: 'agent' }) }, history)
    expect(out).toEqual([
      { role: 'user', content: 'go' },
      {
        role: 'assistant',
        content: 'Looking.',
        tool_calls: [
          { id: 'c0', type: 'function', function: { name: 'read_file', arguments: '{}' } },
        ],
      },
      { role: 'tool', tool_call_id: 'c0', content: 'A' },
      {
        role: 'assistant',
        content: null,
        tool_calls: [
          { id: 'c1', type: 'function', function: { name: 'read_file', arguments: '{}' } },
        ],
      },
      { role: 'tool', tool_call_id: 'c1', content: 'B' },
      { role: 'assistant', content: 'Done.' },
    ])
  })

  it('blanks the oldest tool results first and keeps the latest turn', () => {
    const big = 'x'.repeat(4000)
    const messages = buildMessages({ conversation: conversation() }, [], {
      content: '',
      run: { ...agentRun([big, big, big]), items: agentRun([big, big, big]).items.slice(0, -1) },
    })
    const fitted = fitToolResults(messages, 1500)
    const contents = fitted.filter((m) => m.role === 'tool').map((m) => m.content)
    expect(contents[0]).toMatch(/^\[Output removed/)
    expect(contents[1]).toMatch(/^\[Output removed/)
    expect(contents[2]).toBe(big)
    expect(fitToolResults(messages, Infinity)).toEqual(messages)
  })

  it('drops tool output beyond the newest 40k tokens even with room to spare', () => {
    const huge = 'x'.repeat(100_000)
    const run = agentRun([huge, huge, 'small'])
    const messages = buildMessages({ conversation: conversation() }, [], {
      content: '',
      run: { ...run, items: run.items.slice(0, -1) },
    })
    const contents = fitToolResults(messages, Infinity)
      .filter((m) => m.role === 'tool')
      .map((m) => m.content)
    expect(contents[0]).toMatch(/^\[Output removed/)
    expect(contents[1]).toBe(huge)
    expect(contents[2]).toBe('small')
  })
})
