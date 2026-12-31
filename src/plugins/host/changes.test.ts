import { invoke } from '@tauri-apps/api/core'
import { describe, expect, it, vi } from 'vite-plus/test'

import type { AgentRun, Checkpoint, Message } from '@/lib/types'

import { folderStatus, listChanges, parsePatch, runSources, sumCounts } from './changes'

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(async (cmd: string, { root }: { root: string }) => {
    if (cmd === 'git_branch') return root === '/repo' ? 'main' : null
    return [{ path: 'a.ts', added: 1, removed: 0 }]
  }),
}))

const run = (...checkpoints: Checkpoint[]): AgentRun => ({
  permission: 'auto',
  status: 'done',
  items: [],
  checkpoints,
})
const reply = (id: string, agentRun: AgentRun): Message => ({
  id,
  role: 'assistant',
  variants: [{ content: '', run: agentRun }],
  active: 0,
})
const checkpoint = (id: string, tree: string): Checkpoint => ({
  id,
  root: '/plain',
  tree,
  after: `${tree}-after`,
  files: ['a.ts'],
})

describe('changed files', () => {
  it('compares repositories with their commit and other folders with the first run', async () => {
    const messages = [
      reply('0', run(checkpoint('older', 'x'))),
      reply('1', run(checkpoint('chat', 'first'))),
      reply('2', run(checkpoint('chat', 'second'))),
    ]
    const { branches, files } = await folderStatus(['/repo', '/plain', '/unused'], messages)
    expect(branches).toEqual([{ root: '/repo', branch: 'main' }])
    expect(files.map((f) => [f.name, f.source.trees])).toEqual([
      ['repo/a.ts', undefined],
      ['plain/a.ts', { id: 'chat', from: 'first' }],
    ])
  })

  it('compares the checkpoints around one run', async () => {
    const [file] = await listChanges(runSources(run(checkpoint('chat', 'first'))))
    expect(file?.name).toBe('a.ts')
    expect(vi.mocked(invoke).mock.lastCall).toEqual([
      'diff_files',
      { root: '/plain', trees: { id: 'chat', from: 'first', to: 'first-after' } },
    ])
    expect(runSources(run({ id: 'c', root: '/r', tree: 't', files: ['a'] }))).toEqual([])
    expect(runSources(undefined)).toEqual([])
  })

  it('reads the lines of a patch without its header', () => {
    const patch = [
      'diff --git a/a b/a',
      '--- a/a',
      '+++ b/a',
      '@@ -1,2 +1,2 @@',
      ' same',
      '--- removed',
      '+added',
      '\\ No newline at end of file',
      '',
    ].join('\n')
    expect(parsePatch(patch)).toEqual([
      { change: 'same', text: 'same', old: 1, new: 1 },
      { change: 'removed', text: '-- removed', old: 2 },
      { change: 'added', text: 'added', new: 2 },
    ])
    expect(parsePatch('Binary files a/a and b/a differ\n')).toEqual([])
  })

  it('sums counts, leaving out binary files', () => {
    const counts = [
      { added: 2, removed: 1 },
      { added: null, removed: null },
    ]
    expect(sumCounts(counts)).toEqual({ added: 2, removed: 1 })
  })
})
