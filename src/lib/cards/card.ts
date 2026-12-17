export interface LoreEntry {
  keys: string[]
  content: string
  enabled: boolean
  insertion_order: number
  case_sensitive?: boolean
  constant?: boolean
  selective?: boolean
  secondary_keys?: string[]
  name?: string
  comment?: string
  extensions: Record<string, unknown>
  [field: string]: unknown
}

export interface CharacterBook {
  name?: string
  description?: string
  scan_depth?: number
  token_budget?: number
  recursive_scanning?: boolean
  extensions: Record<string, unknown>
  entries: LoreEntry[]
  [field: string]: unknown
}

export interface CardData {
  name: string
  description: string
  personality: string
  scenario: string
  first_mes: string
  mes_example: string
  creator_notes: string
  system_prompt: string
  post_history_instructions: string
  alternate_greetings: string[]
  group_only_greetings: string[]
  tags: string[]
  creator: string
  character_version: string
  nickname?: string
  character_book?: CharacterBook
  extensions: Record<string, unknown>
  [field: string]: unknown
}

export interface CardV3 {
  spec: 'chara_card_v3'
  spec_version: '3.0'
  data: CardData
}

type Obj = Record<string, unknown>

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const strs = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
const num = (v: unknown): number | undefined => (typeof v === 'number' ? v : undefined)
const obj = (v: unknown): Obj => (isObj(v) ? v : {})

function normalizeEntry(raw: unknown, index: number): LoreEntry {
  const e = obj(raw)
  return {
    ...e,
    keys: strs(e['keys'] ?? e['key']),
    content: str(e['content']),
    enabled: e['enabled'] !== false && e['disable'] !== true,
    insertion_order: num(e['insertion_order']) ?? num(e['order']) ?? index,
    secondary_keys: strs(e['secondary_keys'] ?? e['keysecondary']),
    extensions: obj(e['extensions']),
  }
}

function normalizeBook(raw: unknown): CharacterBook | undefined {
  if (!isObj(raw)) return undefined
  const entries = Array.isArray(raw['entries'])
    ? raw['entries']
    : isObj(raw['entries'])
      ? Object.values(raw['entries'])
      : []
  return {
    ...raw,
    extensions: obj(raw['extensions']),
    entries: entries.map(normalizeEntry),
  }
}

export function emptyCard(name = 'New character'): CardV3 {
  return normalizeCard({ spec: 'chara_card_v3', data: { name } })
}

/** Accepts V1 (flat TavernAI / Pygmalion), V2 and V3 card JSON. */
export function normalizeCard(raw: unknown): CardV3 {
  if (!isObj(raw)) throw new Error('Invalid character card')
  const versioned = raw['spec'] === 'chara_card_v3' || raw['spec'] === 'chara_card_v2'
  const d = versioned ? obj(raw['data']) : raw
  const name = str(d['name']) || str(d['char_name'])
  if (!name) throw new Error('Character card has no name')
  const book = normalizeBook(d['character_book'])
  const data: CardData = {
    ...d,
    name,
    description: str(d['description']) || str(d['char_persona']),
    personality: str(d['personality']),
    scenario: str(d['scenario']) || str(d['world_scenario']),
    first_mes: str(d['first_mes']) || str(d['char_greeting']),
    mes_example: str(d['mes_example']) || str(d['example_dialogue']),
    creator_notes: str(d['creator_notes']) || str(d['creatorcomment']),
    system_prompt: str(d['system_prompt']),
    post_history_instructions: str(d['post_history_instructions']),
    alternate_greetings: strs(d['alternate_greetings']),
    group_only_greetings: strs(d['group_only_greetings']),
    tags: strs(d['tags']),
    creator: str(d['creator']),
    character_version: str(d['character_version']),
    extensions: obj(d['extensions']),
  }
  if (book) data.character_book = book
  else delete data.character_book
  for (const legacy of [
    'char_name',
    'char_persona',
    'world_scenario',
    'char_greeting',
    'example_dialogue',
  ]) {
    delete data[legacy]
  }
  return { spec: 'chara_card_v3', spec_version: '3.0', data }
}

const V3_ONLY = [
  'nickname',
  'creator_notes_multilingual',
  'source',
  'group_only_greetings',
  'creation_date',
  'modification_date',
  'assets',
]

export function toV2(card: CardV3): { spec: 'chara_card_v2'; spec_version: '2.0'; data: Obj } {
  const data: Obj = { ...card.data }
  for (const key of V3_ONLY) delete data[key]
  return { spec: 'chara_card_v2', spec_version: '2.0', data }
}
