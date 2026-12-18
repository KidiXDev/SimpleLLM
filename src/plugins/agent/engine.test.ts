import { describe, expect, it } from 'vite-plus/test'

import { batches, systemPrompt } from './engine'

const call = (name: string) => ({ id: name, name, args: '{}' })

describe('agent engine', () => {
  it('groups consecutive reads and keeps everything else in order, one at a time', () => {
    const calls = ['read_file', 'grep', 'edit_file', 'read_file', 'run_command', 'glob'].map(call)
    const reads = new Set(['read_file', 'grep', 'glob'])
    expect(batches(calls, (n) => reads.has(n)).map((b) => b.map((c) => c.name))).toEqual([
      ['read_file', 'grep'],
      ['edit_file'],
      ['read_file'],
      ['run_command'],
      ['glob'],
    ])
  })

  it('describes the environment, mode and project instructions', () => {
    const prompt = systemPrompt(
      {
        root: '/work',
        git: true,
        tree: ['src/', 'package.json'],
        instructions: { file: 'AGENTS.md', text: 'Use pnpm.' },
      },
      'plan',
    )
    expect(prompt).toContain('Folder: /work')
    expect(prompt).toContain('Git repository: yes')
    expect(prompt).toContain('package.json')
    expect(prompt).toContain('# Project instructions (AGENTS.md)\nUse pnpm.')
    expect(prompt).toMatch(/plan mode.*submit_plan/s)
  })
})
