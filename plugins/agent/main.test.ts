import type { Effect, ModeSpec, ModelTurn, RunContext } from '@plugins/sdk'
import { describe, expect, it, vi } from 'vite-plus/test'

import { parseManifest } from '@/plugins/host/manifest'
import { vmSpawn } from '@/plugins/host/testWorker'
import { workerPlugin } from '@/plugins/host/worker'

import code from './main.js?raw'
import manifest from './manifest.json?raw'

const EFFECTS: Record<string, Effect> = {
  read_file: 'read',
  grep: 'read',
  glob: 'read',
  edit_file: 'write',
  run_command: 'exec',
  submit_plan: 'none',
}

const FILES: Record<string, string> = {
  '.git/HEAD': 'ref',
  'AGENTS.md': 'Use pnpm.',
  'app/AGENTS.md': 'App rules.',
  'api/CLAUDE.md': 'Api rules.',
}

const SKILLS = [
  { name: 'review', description: 'Review a change', automatic: true },
  { name: 'ship', description: 'Release it', automatic: false },
]

async function agentMode(): Promise<ModeSpec> {
  const modes: ModeSpec[] = []
  await workerPlugin(parseManifest(manifest), code, vmSpawn).activate({
    modes: { register: (m) => modes.push(m) },
    tools: { register: vi.fn() },
    commands: { register: vi.fn() },
    views: { register: vi.fn() },
    api: vi.fn(async () => 'Answer in English.'),
  })
  const [mode] = modes
  if (!mode) throw new Error('The agent registered no mode')
  return mode
}

function scriptedRun(
  turns: string[][],
  permission: 'auto' | 'plan' = 'auto',
  folders = [{ name: 'work', path: '/work' }],
) {
  const events: string[] = []
  const requests: { system: string; tools: string[] }[] = []
  const run: RunContext = {
    signal: new AbortController().signal,
    root: folders[0]?.path ?? '',
    folders,
    temporary: false,
    scratchpad: '/tmp/pad',
    skills: async () => SKILLS,
    permission: async () => permission,
    messages: async () => [],
    readFile: async (path) => FILES[path] ?? null,
    listDir: async () => ['src/', 'package.json'],
    write: vi.fn(),
    model: {
      async turn(request): Promise<ModelTurn> {
        requests.push(request)
        const calls = turns.shift() ?? []
        return {
          toolCalls: calls.map((name, i) => ({ id: `${name}${i}`, name, args: '{}' })),
          finishReason: 'stop',
        }
      },
    },
    tools: {
      list: async () => Object.entries(EFFECTS).map(([name, effect]) => ({ name, effect })),
      async call({ name }) {
        events.push(`start ${name}`)
        await new Promise((resolve) => setTimeout(resolve, 1))
        events.push(`end ${name}`)
        return { ok: true, result: '' }
      },
    },
    finish: (status) => void events.push(status),
  }
  return { run, events, requests }
}

describe('agent plugin', () => {
  it('runs consecutive reads together and everything else in order, one at a time', async () => {
    const { run, events } = scriptedRun([['read_file', 'grep', 'edit_file', 'glob', 'run_command']])
    await (await agentMode()).run(run)
    expect(events).toEqual([
      'start read_file',
      'start grep',
      'end read_file',
      'end grep',
      'start edit_file',
      'end edit_file',
      'start glob',
      'end glob',
      'start run_command',
      'end run_command',
      'done',
    ])
  })

  it('describes the environment, mode and project instructions', async () => {
    const { run, events, requests } = scriptedRun([['submit_plan']], 'plan')
    await (await agentMode()).run(run)
    const { system = '', tools = [] } = requests[0] ?? {}
    expect(system).toContain('Folder: /work')
    expect(system).toContain('Git repository: yes')
    expect(system).toContain('package.json')
    expect(system).toContain('Scratchpad: /tmp/pad')
    expect(system).not.toContain('this one is temporary')
    expect(system).toContain('# Project instructions (AGENTS.md)\nUse pnpm.')
    expect(system).toMatch(/plan mode.*submit_plan/s)
    expect(system).toContain('# User instructions\nAnswer in English.')
    expect(tools).toContain('submit_plan')
    expect(events.at(-1)).toBe('plan_ready')
  })

  it('describes every folder with its own instructions, and the skills', async () => {
    const { run, requests } = scriptedRun([], 'auto', [
      { name: 'app', path: '/work/app' },
      { name: 'api', path: '/work/api' },
    ])
    await (await agentMode()).run(run)
    const system = requests[0]?.system ?? ''
    expect(system).toContain('- app (primary): /work/app')
    expect(system).toContain('such as app/README.md')
    expect(system).toContain('# Project instructions (app/AGENTS.md)\nApp rules.')
    expect(system).toContain('# Project instructions (api/CLAUDE.md)\nApi rules.')
    expect(system).toContain('- review: Review a change')
    expect(system).not.toContain('Release it')
  })

  it('reminds the model while the task list is missing or out of date', async () => {
    const { run, requests } = scriptedRun([
      ['read_file'],
      ['update_todos', 'read_file'],
      ...Array.from({ length: 4 }, () => ['edit_file']),
      ['update_todos'],
    ])
    await (await agentMode()).run(run)
    expect(requests.map((r) => r.system.includes('# Reminder'))).toEqual([
      false,
      true,
      false,
      false,
      false,
      false,
      true,
      false,
    ])
  })

  it('offers submit_plan only in plan mode', async () => {
    const { run, requests } = scriptedRun([])
    await (await agentMode()).run(run)
    expect(requests[0]?.tools).not.toContain('submit_plan')
  })
})
