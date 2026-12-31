import { expect, it } from 'vite-plus/test'

import { replySteps, usedTools } from './steps'
import type { Variant } from './types'

const tool = { id: 't', name: 'web_search', args: '{}', round: 0, result: '[]' }
const summary = (variant: Variant) =>
  replySteps(variant).map((s) => (s.kind === 'tool' ? s.tool.name : `${s.kind}: ${s.text}`))

it('splits a reply into its steps in the order they happened', () => {
  const variant = {
    content: 'Looking.Found it.',
    reasoning: 'PlanCheck',
    tools: [{ ...tool, at: 8, reasoningAt: 4 }],
  }
  expect(summary(variant)).toEqual([
    'reasoning: Plan',
    'text: Looking.',
    'web_search',
    'reasoning: Check',
    'text: Found it.',
  ])
})

it('keeps older replies without positions in one piece', () => {
  expect(summary({ content: 'Answer', reasoning: 'Plan', tools: [tool] })).toEqual([
    'reasoning: Plan',
    'web_search',
    'text: Answer',
  ])
})

it('counts only tools that are not shown as a file', () => {
  expect(usedTools({ content: '', tools: [tool] })).toBe(true)
  expect(usedTools({ content: '', tools: [{ ...tool, name: 'create_file' }] })).toBe(false)
  expect(usedTools({ content: '' })).toBe(false)
})
