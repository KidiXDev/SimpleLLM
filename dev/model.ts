import type { ChatBody } from '@/lib/openai'

import { scenarios, type Turn } from './scenarios'

export interface FakeResponse {
  status: number
  chunks: string[]
}

export const json = (value: unknown, status = 200): FakeResponse => ({
  status,
  chunks: [JSON.stringify(value)],
})

const CHUNK = /[\s\S]{1,24}/g
const pieces = (text = '') => text.match(CHUNK) ?? []
const event = (value: object) => `data: ${JSON.stringify(value)}\n\n`
const delta = (value: object) => event({ choices: [{ delta: value }] })

function streamed({ reasoning, text, calls = [] }: Turn, promptLength: number): string[] {
  const chunks = [
    ...pieces(reasoning).map((reasoning_content) => delta({ reasoning_content })),
    ...pieces(text).map((content) => delta({ content })),
    ...calls.flatMap(([name, args], index) => [
      delta({ tool_calls: [{ index, id: crypto.randomUUID(), function: { name } }] }),
      ...pieces(JSON.stringify(args)).map((part) =>
        delta({ tool_calls: [{ index, function: { arguments: part } }] }),
      ),
    ]),
  ]
  const usage = {
    prompt_tokens: Math.ceil(promptLength / 4),
    completion_tokens: chunks.length * 6,
  }
  return [...chunks, event({ choices: [], usage })]
}

function nextTurn({ model, messages, tools = [] }: ChatBody): Turn {
  const { turns = [], endless } = scenarios[model] ?? {}
  const lastUser = messages.findLastIndex((m) => m.role === 'user')
  const step = messages.slice(lastUser).filter((m) => m.role === 'assistant').length
  const turn = turns[endless ? step % turns.length : step] ?? { text: 'Nothing left to do.' }
  const offered = new Set(tools.map((t) => t.function.name))
  const missing = turn.calls?.find(([name]) => !offered.has(name))?.[0]
  return missing ? { text: `This scenario needs the ${missing} tool.` } : turn
}

export function answer(body: ChatBody & { stream?: boolean }): FakeResponse {
  if (!body.stream) return json({ choices: [{ message: { content: 'Demo chat' } }] })
  const turn = nextTurn(body)
  if (turn.error) return json({ error: { message: turn.error } }, 500)
  return { status: 200, chunks: streamed(turn, JSON.stringify(body.messages).length) }
}
