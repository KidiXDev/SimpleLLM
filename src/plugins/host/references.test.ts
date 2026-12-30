import { describe, expect, it } from 'vite-plus/test'

import { mention, mentionedPaths, openMention, slashNames, splitReferences } from './references'

describe('references', () => {
  it('finds mentioned files', () => {
    const text = `Compare @src/a.ts, @"my docs/b c.md" and (see) @api/. Mail me@x.dev about @src/a.ts!`
    expect(mentionedPaths(text)).toEqual(['src/a.ts', 'my docs/b c.md', 'api/'])
    expect(mentionedPaths(`look at ${mention('my docs/b c.md')}`)).toEqual(['my docs/b c.md'])
  })

  it('finds slash names but not paths', () => {
    expect(slashNames('/init, and then /release-notes.')).toEqual(['init', 'release-notes'])
    expect(slashNames('open /usr/bin or a/b')).toEqual([])
  })

  it('splits a message around the references it knows', () => {
    const accepts = {
      command: (name: string, leading: boolean) => name === 'init' || (name === 'plan' && leading),
      path: (path: string) => path !== 'me',
    }
    const text = '/plan /init, see @a.ts. @"b c.md" @me /plan /usr\n'
    const parts = splitReferences(text, accepts)
    expect(parts.map((p) => p.text).join('')).toBe(text)
    expect(parts.filter((p) => p.kind).map((p) => [p.kind, p.text])).toEqual([
      ['command', '/plan'],
      ['command', '/init'],
      ['mention', '@a.ts'],
      ['mention', '@"b c.md"'],
    ])
    expect(splitReferences('plain', accepts)).toEqual([{ text: 'plain' }])
    expect(splitReferences('', accepts)).toEqual([])
  })

  it('sees the mention being typed', () => {
    expect(openMention('fix @src/m')).toEqual({ query: 'src/m', start: 4 })
    expect(openMention('fix @"my do')).toEqual({ query: 'my do', start: 4 })
    expect(openMention('@')).toEqual({ query: '', start: 0 })
    expect(openMention('me@x')).toBeNull()
    expect(openMention('@src/a.ts done')).toBeNull()
  })
})
