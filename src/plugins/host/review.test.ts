import { describe, expect, it } from 'vite-plus/test'

import { parsePatch } from './changes'
import { mentionedPaths } from './references'
import { commentTarget, reviewMessage, type LineRange } from './review'

const LINES = parsePatch('@@ -10,3 +20,4 @@\n one\n-two\n+TWO\n+three\n four\n')
const target = (range: LineRange) => commentTarget(LINES, range)

describe('review comments', () => {
  it('quotes the lines that were picked, in any direction and across both sides', () => {
    expect(target({ start: 21, end: 21, side: 'additions' })).toEqual({
      side: 'additions',
      line: 21,
      place: 'line 21',
      quote: ['+TWO'],
    })
    const across = {
      side: 'additions',
      line: 22,
      place: 'lines 21-22',
      quote: ['-two', '+TWO', '+three'],
    }
    expect(target({ start: 11, side: 'deletions', end: 22, endSide: 'additions' })).toEqual(across)
    expect(target({ start: 22, side: 'additions', end: 11, endSide: 'deletions' })).toEqual(across)
    expect(target({ start: 11, end: 11, side: 'deletions' })?.place).toBe('removed line 11')
    expect(target({ start: 99, end: 21, side: 'additions' })).toBeNull()
  })

  it('writes a message that mentions each file', () => {
    const picked = target({ start: 21, end: 21, side: 'additions' })
    if (!picked) throw new Error('Line 21 is in the patch')
    const comment = { ...picked, id: '1', scope: '', file: 'my docs/a.ts', text: 'Rename it' }
    const message = reviewMessage([comment])
    expect(message).toContain('@"my docs/a.ts" line 21\n> +TWO\nRename it')
    expect(mentionedPaths(message)).toEqual(['my docs/a.ts'])
  })
})
