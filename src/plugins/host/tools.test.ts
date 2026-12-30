import { describe, expect, it } from 'vite-plus/test'

import { numbered } from './tools'

describe('host tools', () => {
  it('numbers lines and marks partial reads', () => {
    expect(numbered('a\nb\n', 1, 10)).toBe('1\ta\n2\tb')
    expect(numbered('a\nb\nc', 2, 1)).toBe('2\tb\n[Lines 2-2 of 3]')
    expect(numbered('', 1, 10)).toBe('[Empty file]')
  })
})
