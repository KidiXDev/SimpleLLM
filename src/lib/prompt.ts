import type { CardData } from './cards/card'
import { activeEntries } from './cards/lorebook'
import { applyMacros } from './cards/macros'
import type { ApiMessage, ContentPart } from './openai'
import {
  activeVariant,
  type Conversation,
  type Message,
  type Persona,
  type Project,
  type ProjectFile,
  type Variant,
} from './types'

export interface PromptContext {
  conversation: Conversation
  character?: CardData | undefined
  persona?: Persona | undefined
  project?: Project & { files: Pick<ProjectFile, 'name' | 'content'>[] }
}

const fileBlock = (name: string, content: string) => `<file name="${name}">\n${content}\n</file>`

export const DEFAULT_ROLEPLAY_PROMPT =
  "Write {{char}}'s next reply in a fictional chat between {{char}} and {{user}}. Stay in character, be descriptive and proactive, and never write {{user}}'s actions or dialogue."

const userName = (ctx: PromptContext) => ctx.persona?.name || 'User'

function expandVariant(variant: Variant): ApiMessage[] {
  const out: ApiMessage[] = []
  const tools = variant.tools ?? []
  const rounds = [...new Set(tools.map((t) => t.round))]
  for (const round of rounds) {
    const steps = tools.filter((t) => t.round === round)
    out.push({
      role: 'assistant',
      content: null,
      tool_calls: steps.map((s) => ({
        id: s.id,
        type: 'function',
        function: { name: s.name, arguments: s.args },
      })),
    })
    for (const s of steps) out.push({ role: 'tool', tool_call_id: s.id, content: s.result ?? '' })
  }
  if (variant.content) out.push({ role: 'assistant', content: variant.content })
  return out
}

function userContent(m: Message): string | ContentPart[] {
  const text = activeVariant(m).content
  if (!m.attachments?.length) return text
  const documents = m.attachments.flatMap((a) => ('text' in a ? [fileBlock(a.name, a.text)] : []))
  const images = m.attachments.flatMap((a): ContentPart[] =>
    'dataUrl' in a ? [{ type: 'image_url', image_url: { url: a.dataUrl } }] : [],
  )
  const fullText = [...documents, text].filter(Boolean).join('\n\n')
  return images.length ? [{ type: 'text', text: fullText }, ...images] : fullText
}

function chatSystem(ctx: PromptContext): string {
  const project = ctx.project
  return [
    project?.instructions,
    ...(project?.files.map((f) => fileBlock(f.name, f.content)) ?? []),
    ctx.conversation.systemPrompt,
  ]
    .filter(Boolean)
    .join('\n\n')
}

function roleplaySystem(ctx: PromptContext, card: CardData, history: Message[]): string {
  const names = { char: card.name, user: userName(ctx) }
  const base = ctx.conversation.systemPrompt || DEFAULT_ROLEPLAY_PROMPT
  const system = card.system_prompt
    ? applyMacros(card.system_prompt, { ...names, original: base })
    : base
  const lore = activeEntries(
    card.character_book,
    history.map((m) => activeVariant(m).content),
  )
  const sections = [
    system,
    card.description && `${card.name}'s description:\n${card.description}`,
    card.personality && `${card.name}'s personality:\n${card.personality}`,
    card.scenario && `Scenario:\n${card.scenario}`,
    ctx.persona?.description && `${names.user}'s description:\n${ctx.persona.description}`,
    lore.length > 0 && `World info:\n${lore.join('\n')}`,
    card.mes_example && `Example dialogue:\n${card.mes_example.replace(/<START>/gi, '---')}`,
  ]
  return applyMacros(sections.filter(Boolean).join('\n\n'), names)
}

const CHARS_PER_TOKEN = 4
const IMAGE_TOKENS = 1000
const MESSAGE_OVERHEAD_TOKENS = 4

function estimateTokens(messages: ApiMessage[]): number {
  let chars = 0
  let tokens = 0
  for (const m of messages) {
    tokens += MESSAGE_OVERHEAD_TOKENS
    if (typeof m.content === 'string') chars += m.content.length
    else if (m.content) {
      for (const part of m.content) {
        if (part.type === 'text') chars += part.text.length
        else tokens += IMAGE_TOKENS
      }
    }
    if (m.role === 'assistant') {
      for (const call of m.tool_calls ?? []) chars += call.function.arguments.length
    }
  }
  return tokens + Math.ceil(chars / CHARS_PER_TOKEN)
}

const expandMessage = (m: Message): ApiMessage[] =>
  m.role === 'user' ? [{ role: 'user', content: userContent(m) }] : expandVariant(activeVariant(m))

/** Builds the request messages for `history`; `pending` is the assistant variant being generated.
 *  The oldest history is dropped until the estimate fits `budget` tokens; the newest message is always kept. */
export function buildMessages(
  ctx: PromptContext,
  history: Message[],
  pending?: Variant,
  budget = Infinity,
): ApiMessage[] {
  const card = ctx.conversation.mode === 'roleplay' ? ctx.character : undefined
  const system = card ? roleplaySystem(ctx, card, history) : chatSystem(ctx)
  const head: ApiMessage[] = system ? [{ role: 'system', content: system }] : []
  const tail: ApiMessage[] = []
  if (card?.post_history_instructions) {
    tail.push({
      role: 'system',
      content: applyMacros(card.post_history_instructions, {
        char: card.name,
        user: userName(ctx),
      }),
    })
  }
  if (pending) tail.push(...expandVariant(pending))
  let used = estimateTokens(head) + estimateTokens(tail)
  const kept: ApiMessage[][] = []
  for (const m of history.toReversed()) {
    const chunk = expandMessage(m)
    used += estimateTokens(chunk)
    if (used > budget && kept.length) break
    kept.unshift(chunk)
  }
  return [...head, ...kept.flat(), ...tail]
}

export function greetings(card: CardData, persona: Persona | undefined): string[] {
  const names = { char: card.name, user: persona?.name || 'User' }
  return [card.first_mes, ...card.alternate_greetings]
    .filter(Boolean)
    .map((g) => applyMacros(g, names))
}
