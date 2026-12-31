import { describe, expect, it } from 'vite-plus/test'

import type { RunItem, ToolItem, Variant } from './types'
import { currentWork } from './work'

const command = (status: ToolItem['status']): ToolItem => ({
  id: status,
  turn: 0,
  type: 'tool',
  name: 'run_command',
  args: '{}',
  effect: 'exec',
  status,
  startedAt: 5,
})
const text: RunItem = { id: 'text', turn: 1, type: 'text', text: 'Done' }

describe('currentWork', () => {
  it.each<[string, RunItem[]]>([
    ['Thinking', []],
    ['Running command', [command('done'), command('running')]],
    ['Waiting for you', [command('awaiting'), command('running')]],
    ['Thinking', [command('done')]],
    ['Writing', [command('done'), text]],
  ])('shows "%s" in an agent run', (label, items) => {
    const run = { permission: 'auto' as const, status: 'running' as const, items }
    expect(currentWork({ content: '', run }).label).toBe(label)
  })

  it('keeps the time of a running command', () => {
    const run = {
      permission: 'auto' as const,
      status: 'running' as const,
      items: [command('running')],
    }
    expect(currentWork({ content: '', run })).toMatchObject({ id: 'running', since: 5 })
  })

  const search = { id: 's', name: 'web_search', args: '{}', round: 0, at: 2 }
  it.each<[string, Variant]>([
    ['Thinking', { content: '', reasoning: 'Plan' }],
    ['Writing', { content: 'Hi' }],
    ['Searching the web', { content: 'Hi', tools: [search] }],
    ['Thinking', { content: 'Hi', tools: [{ ...search, result: '[]' }] }],
    ['Writing', { content: 'Hi, found', tools: [{ ...search, result: '[]' }] }],
  ])('shows "%s" in a chat reply', (label, variant) => {
    expect(currentWork(variant).label).toBe(label)
  })
})
