import type { CardData } from './cards/card'
import { activeEntries } from './cards/lorebook'
import { applyMacros } from './cards/macros'
import type { ApiMessage, ContentPart } from './openai'
import { replyRounds } from './steps'
import {
  activeVariant,
  type Conversation,
  type AgentRun,
  type Message,
  type Persona,
  type Project,
  type ProjectFile,
  type ResolvedOptions,
  type ToolStep,
  type Variant,
} from './types'

export interface PromptContext {
  conversation: Pick<Conversation, 'mode' | 'systemPrompt'>
  character?: CardData | undefined
  persona?: Persona | undefined
  project?: Project & { files: Pick<ProjectFile, 'name' | 'content'>[] }
  preamble?: string
}

const fileBlock = (name: string, content: string) => `<file name="${name}">\n${content}\n</file>`

export const DEFAULT_CHAT_PROMPT = [
  'You are a knowledgeable, direct assistant in a desktop chat app.',
  '- Reply in the language of the user. Start with the answer, not with a preamble or a repeat of the question.',
  '- Match the length to the request: a short question gets a short answer, a complex one gets a complete and organized answer.',
  '- Be accurate. Say when you are unsure, and never invent facts, quotes, links or sources.',
  '- When a request is unclear, make the most likely assumption and state it. Ask only when a wrong guess would waste the work.',
  '- Use Markdown where it helps reading: fenced code blocks with a language, tables for comparisons, lists for steps, and LaTeX between $ signs for math. Write normal prose otherwise.',
  '- Give code that is complete and ready to run, without placeholders.',
].join('\n')

export const DEFAULT_ROLEPLAY_PROMPT =
  "Write {{char}}'s next reply in a fictional chat between {{char}} and {{user}}. Stay in character, be descriptive and proactive, and never write {{user}}'s actions or dialogue."

const userName = (ctx: PromptContext) => ctx.persona?.name || 'User'

export const SUMMARY_PREFIX = 'Summary of my work on this task so far:\n\n'

const toolCall = ({ id, name, args }: Pick<ToolStep, 'id' | 'name' | 'args'>) => ({
  id,
  type: 'function' as const,
  function: { name, arguments: args },
})

function expandRun(run: AgentRun): ApiMessage[] {
  const out: ApiMessage[] = run.summary
    ? [{ role: 'assistant', content: SUMMARY_PREFIX + run.summary }]
    : []
  const summarized = run.summaryTurn ?? -1
  for (const turn of new Set(run.items.map((i) => i.turn))) {
    if (turn <= summarized) continue
    const items = run.items.filter((i) => i.turn === turn)
    const text = items.map((i) => (i.type === 'text' ? i.text : '')).join('')
    const steps = items.filter((i) => i.type === 'tool')
    if (!text && !steps.length) continue
    out.push({
      role: 'assistant',
      content: text || null,
      ...(steps.length && { tool_calls: steps.map(toolCall) }),
    })
    for (const s of steps) out.push({ role: 'tool', tool_call_id: s.id, content: s.result ?? '' })
  }
  return out
}

function expandVariant(variant: Variant): ApiMessage[] {
  if (variant.run) return expandRun(variant.run)
  const out: ApiMessage[] = []
  for (const { text, tools } of replyRounds(variant)) {
    if (!text && !tools.length) continue
    out.push({
      role: 'assistant',
      content: text || null,
      ...(tools.length && { tool_calls: tools.map(toolCall) }),
    })
    for (const t of tools) out.push({ role: 'tool', tool_call_id: t.id, content: t.result ?? '' })
  }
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
  const { project, conversation } = ctx
  const useDefault = conversation.mode === 'chat' && !conversation.systemPrompt
  return [
    ctx.preamble,
    useDefault && DEFAULT_CHAT_PROMPT,
    project?.instructions,
    ...(project?.files.map((f) => fileBlock(f.name, f.content)) ?? []),
    conversation.systemPrompt,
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

export function estimateTokens(messages: ApiMessage[]): number {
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

const DEFAULT_REPLY_TOKENS = 1024
export const AUTO_COMPACT_TOKENS = 400_000
export const MAX_COMPACT_SHARE = 0.9

export const promptBudget = ({
  contextTokens,
  params,
}: Pick<ResolvedOptions, 'contextTokens' | 'params'>) =>
  contextTokens - (params.max_tokens ?? DEFAULT_REPLY_TOKENS)

export const compactAt = (
  options: Pick<ResolvedOptions, 'contextTokens' | 'compactTokens' | 'params'>,
) =>
  Math.min(options.compactTokens, options.contextTokens * MAX_COMPACT_SHARE, promptBudget(options))

function sinceSummary(history: Message[], pending: Variant | undefined): Message[] {
  const run = pending?.run?.summary
    ? history.length
    : history.findLastIndex((m) => activeVariant(m).run?.summary)
  return history.slice(Math.max(0, run - 1))
}

const expandMessage = (m: Message): ApiMessage[] =>
  m.role === 'user' ? [{ role: 'user', content: userContent(m) }] : expandVariant(activeVariant(m))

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
  for (const m of sinceSummary(history, pending).toReversed()) {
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

const ELIDED = '[Output removed to save context. Run the tool again if needed.]'
const PROTECTED_TOOL_TOKENS = 40_000

export function fitToolResults(messages: ApiMessage[], budget: number): ApiMessage[] {
  const lastAssistant = messages.findLastIndex((m) => m.role === 'assistant')
  const stale = new Set<number>()
  let recent = 0
  for (let i = lastAssistant - 1; i >= 0; i--) {
    const m = messages[i]
    if (m?.role !== 'tool') continue
    recent += Math.ceil(m.content.length / CHARS_PER_TOKEN)
    if (recent > PROTECTED_TOOL_TOKENS) stale.add(i)
  }
  let used = estimateTokens(messages)
  return messages.map((m, i) => {
    if (m.role !== 'tool' || i > lastAssistant || m.content === ELIDED) return m
    if (!stale.has(i) && used <= budget) return m
    used -= Math.ceil((m.content.length - ELIDED.length) / CHARS_PER_TOKEN)
    return { ...m, content: ELIDED }
  })
}
