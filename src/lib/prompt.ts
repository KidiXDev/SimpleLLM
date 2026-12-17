import type { CardData } from './cards/card'
import { activeEntries } from './cards/lorebook'
import { applyMacros } from './cards/macros'
import type { ApiMessage, ContentPart } from './openai'
import { activeVariant, type Conversation, type Message, type Persona, type Variant } from './types'

export interface PromptContext {
  conversation: Conversation
  character?: CardData | undefined
  persona?: Persona | undefined
}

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
  return [
    { type: 'text', text },
    ...m.attachments.map((a): ContentPart => ({
      type: 'image_url',
      image_url: { url: a.dataUrl },
    })),
  ]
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

/** Builds the request messages for `history`; `pending` is the assistant variant being generated. */
export function buildMessages(
  ctx: PromptContext,
  history: Message[],
  pending?: Variant,
): ApiMessage[] {
  const card = ctx.conversation.mode === 'roleplay' ? ctx.character : undefined
  const system = card ? roleplaySystem(ctx, card, history) : ctx.conversation.systemPrompt
  const out: ApiMessage[] = system ? [{ role: 'system', content: system }] : []
  for (const m of history) {
    if (m.role === 'user') out.push({ role: 'user', content: userContent(m) })
    else out.push(...expandVariant(activeVariant(m)))
  }
  if (card?.post_history_instructions) {
    out.push({
      role: 'system',
      content: applyMacros(card.post_history_instructions, {
        char: card.name,
        user: userName(ctx),
      }),
    })
  }
  if (pending) out.push(...expandVariant(pending))
  return out
}

export function greetings(card: CardData, persona: Persona | undefined): string[] {
  const names = { char: card.name, user: persona?.name || 'User' }
  return [card.first_mes, ...card.alternate_greetings]
    .filter(Boolean)
    .map((g) => applyMacros(g, names))
}
