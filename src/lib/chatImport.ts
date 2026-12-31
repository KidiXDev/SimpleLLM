import {
  EFFORTS,
  newId,
  type Attachment,
  type Message,
  type Params,
  type ToolStep,
  type Variant,
} from './types'

export interface ImportedChat {
  title: string
  characterId: string | null
  characterName: string | null
  systemPrompt: string
  params: Params
  createdAt: number | null
  messages: Message[]
}

type Json = Record<string, unknown>

const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)
const text = (v: unknown): string => (typeof v === 'string' ? v : '')
const optionalText = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined)
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const clampIndex = (i: unknown, length: number) =>
  Math.min(Math.max(Number.isInteger(i) ? (i as number) : 0, 0), Math.max(length - 1, 0))

function parseParams(v: unknown): Params {
  const params: Params = {}
  if (!isObject(v)) return params
  for (const key of [
    'temperature',
    'top_p',
    'max_tokens',
    'frequency_penalty',
    'presence_penalty',
  ] as const) {
    const value = v[key]
    if (typeof value === 'number' && Number.isFinite(value)) params[key] = value
  }
  const effort = EFFORTS.find((e) => e === v['reasoning_effort'])
  if (effort) params.reasoning_effort = effort
  return params
}

function parseTool(v: unknown): ToolStep | null {
  if (!isObject(v) || typeof v['name'] !== 'string') return null
  return {
    id: text(v['id']) || newId(),
    name: v['name'],
    args: text(v['args']),
    round: Number.isInteger(v['round']) ? (v['round'] as number) : 0,
    ...(Number.isInteger(v['at']) ? { at: v['at'] as number } : {}),
    ...(Number.isInteger(v['reasoningAt']) ? { reasoningAt: v['reasoningAt'] as number } : {}),
    ...(typeof v['result'] === 'string' ? { result: v['result'] } : {}),
  }
}

function parseVariant(v: unknown): Variant {
  if (!isObject(v)) return { content: text(v) }
  const variant: Variant = { content: text(v['content']) }
  const reasoning = optionalText(v['reasoning'])
  if (reasoning) variant.reasoning = reasoning
  const tools = list(v['tools'])
    .map(parseTool)
    .filter((t) => t !== null)
  if (tools.length) variant.tools = tools
  return variant
}

function parseAttachment(v: unknown): Attachment | null {
  if (!isObject(v)) return null
  const name = text(v['name'])
  if (typeof v['text'] === 'string') return { name: name || 'file', text: v['text'] }
  const dataUrl = text(v['dataUrl'])
  return dataUrl.startsWith('data:image/') ? { name: name || 'image', dataUrl } : null
}

function parseMessage(v: unknown): Message | null {
  if (!isObject(v) || (v['role'] !== 'user' && v['role'] !== 'assistant')) return null
  const variants = list(v['variants']).map(parseVariant)
  if (!variants.length) return null
  const attachments = list(v['attachments'])
    .map(parseAttachment)
    .filter((a) => a !== null)
  return {
    id: newId(),
    role: v['role'],
    variants,
    active: clampIndex(v['active'], variants.length),
    ...(attachments.length ? { attachments } : {}),
  }
}

function parseSimpleLlm(data: Json): ImportedChat {
  const conversation = isObject(data['conversation']) ? data['conversation'] : {}
  const createdAt = conversation['createdAt']
  return {
    title: text(conversation['title']),
    characterId: optionalText(conversation['characterId']) ?? null,
    characterName: null,
    systemPrompt: text(conversation['systemPrompt']),
    params: parseParams(conversation['params']),
    createdAt: typeof createdAt === 'number' ? createdAt : null,
    messages: list(data['messages'])
      .map(parseMessage)
      .filter((m) => m !== null),
  }
}

function parseSillyTavern(lines: Json[], fileName: string): ImportedChat {
  const [header] = lines
  const characterName = optionalText(header?.['character_name']) ?? null
  const messages: Message[] = []
  for (const line of lines) {
    if (typeof line['mes'] !== 'string' || line['is_system'] === true) continue
    const swipes = list(line['swipes']).filter((s) => typeof s === 'string')
    const variants = (swipes.length ? swipes : [line['mes']]).map((content) => ({ content }))
    messages.push({
      id: newId(),
      role: line['is_user'] === true ? 'user' : 'assistant',
      variants,
      active: clampIndex(line['swipe_id'], variants.length),
    })
  }
  const created = Date.parse(text(header?.['create_date']))
  return {
    title: characterName ?? fileName.replace(/\.[^.]+$/, ''),
    characterId: null,
    characterName,
    systemPrompt: '',
    params: {},
    createdAt: Number.isNaN(created) ? null : created,
    messages,
  }
}

export function parseChatFile(fileName: string, contents: string): ImportedChat {
  const trimmed = contents.trim()
  let whole: unknown
  try {
    whole = JSON.parse(trimmed)
  } catch {
    whole = undefined
  }
  const chat = isObject(whole)
    ? whole['version'] === 1
      ? parseSimpleLlm(whole)
      : parseSillyTavern([whole], fileName)
    : parseSillyTavern(
        trimmed
          .split(/\r?\n/)
          .filter(Boolean)
          .map((line) => JSON.parse(line) as unknown)
          .filter(isObject),
        fileName,
      )
  if (!chat.messages.length) throw new Error('No messages found')
  return chat
}
