import { describe, expect, it } from 'vite-plus/test'

import { isSensitive, replaceText } from './edit'

describe('replaceText', () => {
  it('replaces one exact match and refuses ambiguous ones', () => {
    expect(replaceText('a b a', 'b', 'c')).toEqual({ content: 'a c a', count: 1, fuzzy: false })
    expect(() => replaceText('a b a', 'a', 'c')).toThrow(/matches 2 places/)
    expect(replaceText('a b a', 'a', 'c', true)).toMatchObject({ content: 'c b c', count: 2 })
    expect(() => replaceText('abc', 'x', 'y')).toThrow(/not found/)
    expect(() => replaceText('abc', 'b', 'b')).toThrow(/same/)
  })

  it('matches across whitespace differences and keeps the file indentation', () => {
    const file = 'function f() {\n    if (x) {\n        return 1\n    }\n}\n'
    const out = replaceText(file, '  if (x) {\n    return 1\n  }', '  if (x) {\n    return 2\n  }')
    expect(out.fuzzy).toBe(true)
    expect(out.content).toBe('function f() {\n    if (x) {\n      return 2\n    }\n}\n')
    const spaced = replaceText('const  a =  1\n', 'const a = 1', 'const a = 2')
    expect(spaced.content).toBe('const a = 2\n')
  })

  it('keeps CRLF line endings', () => {
    expect(replaceText('a\r\nb\r\n', 'a\nb', 'x\ny').content).toBe('x\r\ny\r\n')
    expect(replaceText('a\r\nb\r\n', 'b', 'c\nd').content).toBe('a\r\nc\r\nd\r\n')
  })
})

describe('isSensitive', () => {
  it('flags secrets but not their templates', () => {
    for (const p of ['.env', 'app/.env.local', 'id_rsa', 'certs/server.pem', '.npmrc']) {
      expect(isSensitive(p), p).toBe(true)
    }
    for (const p of ['.env.example', 'src/env.ts', 'id_rsa.pub', 'README.md']) {
      expect(isSensitive(p), p).toBe(false)
    }
  })
})
