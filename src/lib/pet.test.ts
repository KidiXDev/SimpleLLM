import { describe, expect, it } from 'vite-plus/test'

import { petLayers, SPRITES } from './pet'

describe('pet sprites', () => {
  it('keeps every drawn row 16 pixels wide', () => {
    for (const [name, sprite] of Object.entries(SPRITES)) {
      for (const row of sprite) {
        if (row) expect(row.length, name).toBe(16)
      }
    }
  })

  it('merges horizontal runs into one path segment', () => {
    const body = petLayers('idle').find((l) => l.name === 'body')
    expect(body?.d).toContain('M7 14h8v1h-8z')
  })

  it('swaps eyes for a mask when masked', () => {
    const names = petLayers('idle', true).map((l) => l.name)
    expect(names).toContain('mask')
    expect(names).not.toContain('eyes-blink')
  })
})
