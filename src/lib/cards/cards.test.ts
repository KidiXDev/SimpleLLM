import { strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vite-plus/test'

import { normalizeCard } from './card'
import { cardToPng, parseCardFile } from './io'
import { activeEntries } from './lorebook'
import { applyMacros } from './macros'
import { bytesToBase64, readTextChunks, utf8ToBase64, writeTextChunks } from './png'

const PNG_1PX = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  ),
  (c) => c.charCodeAt(0),
)

describe('normalizeCard', () => {
  it('reads V1 flat cards', () => {
    const card = normalizeCard({
      name: 'Ann',
      description: 'd',
      first_mes: 'hi',
      mes_example: 'ex',
    })
    expect(card.spec).toBe('chara_card_v3')
    expect(card.data).toMatchObject({
      name: 'Ann',
      description: 'd',
      first_mes: 'hi',
      alternate_greetings: [],
    })
  })

  it('maps legacy Pygmalion field names', () => {
    const card = normalizeCard({
      char_name: 'Bo',
      char_persona: 'p',
      char_greeting: 'g',
      world_scenario: 's',
    })
    expect(card.data).toMatchObject({ name: 'Bo', description: 'p', first_mes: 'g', scenario: 's' })
    expect(card.data['char_name']).toBeUndefined()
  })

  it('keeps V2/V3 data, extensions and unknown fields', () => {
    const card = normalizeCard({
      spec: 'chara_card_v2',
      spec_version: '2.0',
      data: {
        name: 'Cy',
        alternate_greetings: ['a', 3],
        extensions: { depth_prompt: { depth: 4 } },
        custom: true,
        character_book: { entries: [{ keys: ['k'], content: 'c', insertion_order: 2 }] },
      },
    })
    expect(card.data.alternate_greetings).toEqual(['a'])
    expect(card.data.extensions).toEqual({ depth_prompt: { depth: 4 } })
    expect(card.data['custom']).toBe(true)
    expect(card.data.character_book?.entries[0]).toMatchObject({
      keys: ['k'],
      enabled: true,
      insertion_order: 2,
    })
  })

  it('rejects cards without a name', () => {
    expect(() => normalizeCard({ spec: 'chara_card_v3', data: {} })).toThrow()
  })
})

describe('card files', () => {
  const card = normalizeCard({ spec: 'chara_card_v3', data: { name: 'Dé', nickname: 'D' } })

  it('round-trips PNG with V2 and V3 chunks', () => {
    const png = cardToPng(card, PNG_1PX)
    const chunks = readTextChunks(png)
    expect(Object.keys(chunks).toSorted()).toEqual(['ccv3', 'chara'])
    const parsed = parseCardFile('x.png', png)
    expect(parsed.card.data.name).toBe('Dé')
    expect(parsed.card.data.nickname).toBe('D')
    expect(parsed.avatar).toMatch(/^data:image\/png;base64,/)
    expect(readTextChunks(cardToPng(card, png))).toEqual(chunks)
  })

  it('reads V2-only PNG cards', () => {
    const v2 = { spec: 'chara_card_v2', spec_version: '2.0', data: { name: 'Eve' } }
    const png = writeTextChunks(PNG_1PX, { chara: utf8ToBase64(JSON.stringify(v2)) })
    expect(parseCardFile('eve.png', png).card.data.name).toBe('Eve')
  })

  it('reads CHARX with an embedded icon', () => {
    const v3 = {
      spec: 'chara_card_v3',
      data: {
        name: 'Fay',
        assets: [{ type: 'icon', uri: 'embeded://assets/icon/main.png', name: 'main', ext: 'png' }],
      },
    }
    const zip = zipSync({
      'card.json': strToU8(JSON.stringify(v3)),
      'assets/icon/main.png': PNG_1PX,
    })
    const parsed = parseCardFile('fay.charx', zip)
    expect(parsed.card.data.name).toBe('Fay')
    expect(parsed.avatar).toMatch(/^data:image\/png;base64,/)
  })

  it('reads JSON and rejects unknown files', () => {
    expect(parseCardFile('g.json', strToU8('{"name":"Gus"}')).card.data.name).toBe('Gus')
    expect(() => parseCardFile('a.txt', strToU8('x'))).toThrow()
  })

  it('encodes bytes across chunk boundaries', () => {
    const bytes = Uint8Array.from({ length: 65_537 }, (_, i) => i % 256)
    const decoded = Uint8Array.from(atob(bytesToBase64(bytes)), (byte) => byte.charCodeAt(0))
    expect(decoded).toEqual(bytes)
  })
})

describe('macros', () => {
  it('replaces names case-insensitively', () => {
    expect(
      applyMacros('{{char}} meets {{User}}; <BOT>/<user> {{original}}', {
        char: 'A',
        user: 'B',
        original: 'O',
      }),
    ).toBe('A meets B; A/B O')
  })

  it('preserves literal dollar sequences in macro values', () => {
    expect(
      applyMacros('{{char}} meets {{user}} {{original}}', {
        char: 'Ca$$idy',
        user: 'A$&',
        original: 'B$$',
      }),
    ).toBe('Ca$$idy meets A$& B$$')
  })
})

const entry = (content: string, extra: object = {}) => ({
  keys: ['dragon'],
  content,
  enabled: true,
  insertion_order: 0,
  extensions: {},
  ...extra,
})

describe('activeEntries', () => {
  it('uses only always-on entries at scan depth zero', () => {
    const book = {
      scan_depth: 0,
      extensions: {},
      entries: [entry('keyword'), entry('always', { constant: true })],
    }
    expect(activeEntries(book, ['dragon'])).toEqual(['always'])
  })

  it('activates by keyword, constant and secondary keys within scan depth', () => {
    const book = {
      scan_depth: 2,
      extensions: {},
      entries: [
        entry('second', { insertion_order: 2 }),
        entry('always', { keys: [], constant: true, insertion_order: 1 }),
        entry('off', { enabled: false }),
        entry('needs fire', { selective: true, secondary_keys: ['fire'] }),
        entry('old', { keys: ['castle'] }),
      ],
    }
    expect(activeEntries(book, ['the castle', 'a', 'A DRAGON appears'])).toEqual([
      'always',
      'second',
    ])
    expect(activeEntries(book, ['dragon fire'])).toEqual(['needs fire', 'always', 'second'])
  })

  it('respects the token budget', () => {
    const book = {
      token_budget: 2,
      extensions: {},
      entries: [entry('x'.repeat(10)), entry('short')],
    }
    expect(activeEntries(book, ['dragon'])).toEqual(['short'])
  })
})
