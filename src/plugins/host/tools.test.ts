import { describe, expect, it } from 'vite-plus/test'

import { normPath, numbered } from './tools'

describe('host tools', () => {
  it('normalizes paths the way the Rust side reports them', () => {
    expect(normPath('/work', './src//a.ts')).toBe('src/a.ts')
    expect(normPath('/work/', '/work/src/a.ts')).toBe('src/a.ts')
    expect(normPath('C:\\work', 'C:\\work\\src\\a.ts')).toBe('src/a.ts')
    expect(normPath('/work', '/work')).toBe('.')
    expect(normPath('/work', 'src/')).toBe('src')
  })

  it('numbers lines and marks partial reads', () => {
    expect(numbered('a\nb\n', 1, 10)).toBe('1\ta\n2\tb')
    expect(numbered('a\nb\nc', 2, 1)).toBe('2\tb\n[Lines 2-2 of 3]')
    expect(numbered('', 1, 10)).toBe('[Empty file]')
  })
})
