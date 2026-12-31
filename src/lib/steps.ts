import { CREATE_FILE } from './tools'
import type { ToolStep, Variant } from './types'

interface ReplyRound {
  reasoning: string
  text: string
  tools: ToolStep[]
}

export type WorkStep =
  | { kind: 'reasoning'; id: string; text: string }
  | { kind: 'tool'; id: string; tool: ToolStep }

export type ReplyStep = WorkStep | { kind: 'text'; id: string; text: string }

export const usedTools = ({ tools = [] }: Variant) => tools.some((t) => t.name !== CREATE_FILE)

/** Replies saved without positions keep their old order: reasoning, tools, then text. */
export function replyRounds({ content, reasoning = '', tools = [] }: Variant): ReplyRound[] {
  let textAt = 0
  let reasoningAt = 0
  const rounds = [...new Set(tools.map((t) => t.round))].map((round) => {
    const steps = tools.filter((t) => t.round === round)
    const textEnd = steps[0]?.at ?? textAt
    const reasoningEnd = steps[0]?.reasoningAt ?? reasoning.length
    const done = {
      reasoning: reasoning.slice(reasoningAt, reasoningEnd),
      text: content.slice(textAt, textEnd),
      tools: steps,
    }
    textAt = textEnd
    reasoningAt = reasoningEnd
    return done
  })
  return [
    ...rounds,
    { reasoning: reasoning.slice(reasoningAt), text: content.slice(textAt), tools: [] },
  ]
}

export function replySteps(variant: Variant, streaming: boolean): ReplyStep[] {
  const rounds = replyRounds(variant)
  const steps = rounds.flatMap(({ reasoning, text, tools }, i): ReplyStep[] => [
    ...(reasoning.trim()
      ? [{ kind: 'reasoning' as const, id: `reasoning-${i}`, text: reasoning }]
      : []),
    ...(text.trim() ? [{ kind: 'text' as const, id: `text-${i}`, text }] : []),
    ...tools.map((tool, j) => ({ kind: 'tool' as const, id: `tool-${i}-${j}`, tool })),
  ])
  const last = steps.at(-1)
  const waiting = !last || (last.kind === 'tool' && last.tool.result !== undefined)
  if (streaming && waiting) {
    steps.push({ kind: 'reasoning', id: `reasoning-${rounds.length - 1}`, text: '' })
  }
  return steps
}
