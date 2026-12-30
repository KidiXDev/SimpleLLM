import { describe, expect, it } from 'vite-plus/test'

import { formatDuration } from '@/lib/duration'
import type { ToolItem } from '@/lib/types'

import { fileDiff } from './toolInfo'

const item = (name: string, args: object): ToolItem => ({
  id: '1',
  turn: 0,
  type: 'tool',
  name,
  args: JSON.stringify(args),
  effect: 'write',
  status: 'done',
})

const diff = (oldText: string, newText: string) =>
  fileDiff(item('edit_file', { old_string: oldText, new_string: newText }))?.map(
    (l) => `${{ same: ' ', removed: '-', added: '+' }[l.change]}${l.text}`,
  )

describe('tool details', () => {
  it('marks only the lines an edit changes', () => {
    expect(diff('a\nb\nc', 'a\nx\ny\nc')).toEqual([' a', '-b', '+x', '+y', ' c'])
    expect(diff('a\na', 'a')).toEqual([' a', '-a'])
    expect(diff('a', 'a\na')).toEqual([' a', '+a'])
    expect(fileDiff(item('write_file', { content: 'a\nb' }))).toHaveLength(2)
    expect(fileDiff(item('read_file', { path: 'a' }))).toBeNull()
  })

  it('formats durations', () => {
    expect([400, 12_000, 72_000, 3_780_000].map(formatDuration)).toEqual([
      '0s',
      '12s',
      '1m 12s',
      '1h 3m',
    ])
  })
})
