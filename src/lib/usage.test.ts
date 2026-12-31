import { describe, expect, it } from 'vite-plus/test'

import { addUsage, tokensPerSecond } from './usage'

describe('tokensPerSecond', () => {
  it('covers every request of a reply', () => {
    const first = { prompt: 10, completion: 30, generationMs: 500 }
    const second = { prompt: 50, completion: 70, generationMs: 1500 }
    expect(tokensPerSecond(addUsage(addUsage(undefined, first), second))).toBe(50)
  })

  it('is unknown when part of the usage is untimed or too short to measure', () => {
    const timed = { prompt: 10, completion: 30, generationMs: 500 }
    expect(tokensPerSecond(addUsage({ prompt: 10, completion: 30 }, timed))).toBeUndefined()
    expect(tokensPerSecond({ ...timed, generationMs: 5 })).toBeUndefined()
  })
})
