import { describe, expect, it } from 'vite-plus/test'

import { mention, mentionedPaths, openMention, slashNames } from './references'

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

  it('sees the mention being typed', () => {
    expect(openMention('fix @src/m')).toEqual({ query: 'src/m', start: 4 })
    expect(openMention('fix @"my do')).toEqual({ query: 'my do', start: 4 })
    expect(openMention('@')).toEqual({ query: '', start: 0 })
    expect(openMention('me@x')).toBeNull()
    expect(openMention('@src/a.ts done')).toBeNull()
  })
})
