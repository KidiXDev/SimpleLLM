import type { PluginManifest } from '@plugins/sdk'
import { invoke } from '@tauri-apps/api/core'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test'

import {
  completeChat,
  streamChat,
  type ChatBody,
  type StreamEvent,
  type StreamResult,
} from '@/lib/openai'
import { SUMMARY_PREFIX } from '@/lib/prompt'
import { activeVariant, unsetOptions, type Permission, type ToolItem } from '@/lib/types'
import { useChats } from '@/stores/chats'
import { usePlugins } from '@/stores/plugins'
import { useProjects } from '@/stores/projects'
import { useSettings } from '@/stores/settings'

import { parseManifest } from './manifest'
import { pluginData } from './testData'
import type * as WorkerModule from './worker'
import { workerPlugin } from './worker'

vi.mock('@/lib/db', () => ({
  execute: vi.fn(async () => {}),
  select: vi.fn(async () => []),
  getSetting: vi.fn(async (_key: string, fallback: unknown) => fallback),
  setSetting: vi.fn(async () => {}),
}))
vi.mock('@/lib/secrets', () => ({
  getSecret: vi.fn(async () => null),
  setSecret: vi.fn(async () => {}),
  deleteSecret: vi.fn(async () => {}),
}))
vi.mock('@/lib/openai', () => ({
  streamChat: vi.fn(),
  completeChat: vi.fn(async () => 'A title'),
  listModels: vi.fn(async () => ({ models: [], contextLimits: {} })),
}))

vi.mock('./worker', async (importOriginal) => {
  const original = await importOriginal<typeof WorkerModule>()
  const { vmSpawn } = await import('./testWorker')
  return {
    ...original,
    workerPlugin: (manifest: PluginManifest, code: string) =>
      original.workerPlugin(manifest, code, vmSpawn),
  }
})

const SNAPSHOT = 'a'.repeat(40)
const AFTER = 'b'.repeat(40)
const TEMP = { folder: '/tmp/chat/files', scratchpad: '/tmp/chat/scratchpad' }

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(async (cmd: string, args: { path?: string; root?: string }) => {
    switch (cmd) {
      case 'ws_read':
        if (args.path === 'SKILL.md') return { path: 'SKILL.md', content: 'Be kind.', mtime: 1 }
        if (args.path === 'src/a.ts') return { path: 'src/a.ts', content: 'one\n', mtime: 1 }
        if (args.path === '.env') return { path: '.env', content: 'KEY=1', mtime: 1 }
        throw new Error(`No such file: ${args.path}`)
      case 'ws_write':
        return { path: args.path, mtime: 5 }
      case 'ws_list':
        return { entries: ['src/'], truncated: false }
      case 'skill_files':
        return [
          { name: 'review', folder: '/home/skills/review', content: '---\ndescription: R\n---' },
        ]
      case 'temp_open':
        return TEMP
      case 'proc_run':
        return { code: 0, timedOut: false }
      case 'snapshot_track':
        return SNAPSHOT
      case 'snapshot_changes':
        return { tree: AFTER, files: [{ path: 'src/a.ts', added: 2, removed: 1 }] }
      default:
        return pluginData(cmd, args) ?? null
    }
  }),
  Channel: vi.fn(),
}))

type Turn = { text?: string; calls?: { name: string; args: object }[]; prompt?: number }

const bodies: ChatBody[] = []

function script(turns: Turn[]) {
  bodies.length = 0
  let n = 0
  vi.mocked(streamChat).mockImplementation(
    async (_ep, body, _signal, onEvent: (e: StreamEvent) => void): Promise<StreamResult> => {
      bodies.push(structuredClone(body))
      const turn = turns[n++] ?? { text: 'Done' }
      if (turn.text) onEvent({ type: 'content', text: turn.text })
      return {
        toolCalls: (turn.calls ?? []).map((c, i) => ({
          id: `call${n}-${i}`,
          type: 'function',
          function: { name: c.name, arguments: JSON.stringify(c.args) },
        })),
        finishReason: turn.calls ? 'tool_calls' : 'stop',
        usage: turn.prompt ? { prompt: turn.prompt, completion: 1 } : null,
      }
    },
  )
}

const writeFile = (path: string) => ({ name: 'write_file', args: { path, content: 'hi' } })
const offeredTools = (i: number) => (bodies[i]?.tools ?? []).map((t) => t.function.name)
const invoked = (cmd: string) => vi.mocked(invoke).mock.calls.filter(([c]) => c === cmd)

async function agentChat(permission: Permission) {
  const plugins = usePlugins()
  await plugins.setEnabled('simplellm.agent', true, true)
  const chats = useChats()
  const c = chats.create({ mode: 'agent' })
  c.agent = { mode: 'agent', root: '/work', permission }
  return { chats, plugins, c }
}

function lastRun(chats: ReturnType<typeof useChats>, id: string) {
  const reply = chats.messages[id]?.at(-1)
  return reply && activeVariant(reply)
}

const toolItems = (chats: ReturnType<typeof useChats>, id: string) =>
  (lastRun(chats, id)?.run?.items ?? []).filter((i): i is ToolItem => i.type === 'tool')

async function approveNext(plugins: ReturnType<typeof usePlugins>) {
  await vi.waitFor(() => expect(Object.keys(plugins.pending)).toHaveLength(1))
  return Object.keys(plugins.pending)[0] ?? ''
}

describe('agent runs', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.mocked(invoke).mockClear()
    useSettings().providers = [
      {
        id: 'p',
        name: 'P',
        baseUrl: 'http://x',
        headers: {},
        models: ['m'],
        contextLimits: {},
        modelId: null,
        defaults: unsetOptions(),
      },
    ]
  })

  it('waits for approval in manual mode, then writes, answers and records changes', async () => {
    script([{ calls: [{ name: 'write_file', args: { path: 'a.txt', content: 'hi' } }] }])
    const { chats, plugins, c } = await agentChat('manual')
    const sending = chats.send(c, 'make a file')
    const id = await approveNext(plugins)
    const item = toolItems(chats, c.id)[0]
    expect(item).toMatchObject({ status: 'awaiting', approval: { reasons: [], always: true } })
    expect(invoked('ws_write')).toHaveLength(0)

    plugins.answer(id, 'allow')
    await sending

    const variant = lastRun(chats, c.id)
    expect(variant?.run).toMatchObject({
      status: 'done',
      checkpoints: [{ id: c.id, root: '/work', tree: SNAPSHOT, after: AFTER, files: ['src/a.ts'] }],
      changes: ['src/a.ts'],
      counts: { 'src/a.ts': { added: 2, removed: 1 } },
    })
    expect(variant?.content).toBe('Done')
    expect(toolItems(chats, c.id)[0]).toMatchObject({ status: 'done', result: 'Wrote a.txt' })
    expect(toolItems(chats, c.id)[0]?.approval).toBeUndefined()
    expect(invoked('ws_write')[0]?.[1]).toEqual({
      root: '/work',
      path: 'a.txt',
      content: 'hi',
      expectedMtime: 0,
    })
    const followUp = bodies[1]?.messages.slice(-2)
    expect(followUp?.[0]).toMatchObject({ role: 'assistant', tool_calls: [{ id: 'call1-0' }] })
    expect(followUp?.[1]).toEqual({ role: 'tool', tool_call_id: 'call1-0', content: 'Wrote a.txt' })

    await chats.revert(c, chats.messages[c.id]?.at(-1)?.id ?? '')
    expect(invoked('snapshot_revert')[0]?.[1]).toEqual({
      id: c.id,
      root: '/work',
      from: SNAPSHOT,
      files: ['src/a.ts'],
    })
    expect(lastRun(chats, c.id)?.run?.reverted).toBe(true)
  })

  it('records how much context the last turn used', async () => {
    script([
      { calls: [{ name: 'list_dir', args: {} }], prompt: 200 },
      { text: 'Done', prompt: 500 },
    ])
    const { chats, c } = await agentChat('auto')
    await chats.send(c, 'look')
    expect(lastRun(chats, c.id)).toMatchObject({
      run: { context: 501 },
      usage: { prompt: 700, completion: 2 },
    })
  })

  it("sends the user's reason to the model when they deny", async () => {
    script([{ calls: [{ name: 'run_command', args: { command: 'rm -rf build' } }] }])
    const { chats, plugins, c } = await agentChat('manual')
    const sending = chats.send(c, 'clean')
    plugins.answer(await approveNext(plugins), 'deny', 'use npm run clean')
    await sending
    expect(toolItems(chats, c.id)[0]?.status).toBe('denied')
    expect(bodies[1]?.messages.at(-1)?.content).toContain('npm run clean')
  })

  it('runs read-only commands without asking in manual mode', async () => {
    script([{ calls: [{ name: 'run_command', args: { command: 'git status && ls' } }] }])
    const { chats, plugins, c } = await agentChat('manual')
    await chats.send(c, 'look')
    expect(plugins.pending).toEqual({})
    expect(toolItems(chats, c.id)[0]?.status).toBe('done')
  })

  it('remembers "Always allow" for edits and command prefixes', async () => {
    script([
      { calls: [{ name: 'run_command', args: { command: 'npm test' } }] },
      { calls: [{ name: 'run_command', args: { command: 'npm test -- --run' } }] },
      { calls: [{ name: 'run_command', args: { command: 'npm install' } }] },
    ])
    const { chats, plugins, c } = await agentChat('manual')
    const sending = chats.send(c, 'go')
    plugins.answer(await approveNext(plugins), 'always')
    plugins.answer(await approveNext(plugins), 'allow')
    await sending
    expect(toolItems(chats, c.id).map((i) => i.status)).toEqual(['done', 'done', 'done'])
    expect(invoked('proc_run')).toHaveLength(3)
  })

  it('still asks for risky commands in auto mode, without "Always allow"', async () => {
    script([{ calls: [{ name: 'run_command', args: { command: 'git push --force' } }] }])
    const { chats, plugins, c } = await agentChat('auto')
    const sending = chats.send(c, 'ship')
    const id = await approveNext(plugins)
    expect(toolItems(chats, c.id)[0]?.approval).toEqual({
      reasons: ['Risky command'],
      always: false,
    })
    plugins.answer(id, 'deny')
    await sending
    expect(invoked('proc_run')).toHaveLength(0)
  })

  it('asks before reading secrets in manual mode', async () => {
    script([{ calls: [{ name: 'read_file', args: { path: '.env' } }] }])
    const { chats, plugins, c } = await agentChat('manual')
    const sending = chats.send(c, 'read env')
    await approveNext(plugins)
    expect(toolItems(chats, c.id)[0]?.approval?.reasons).toEqual(['Sensitive file'])
    chats.stop(c.id)
    await sending
  })

  it('keeps plan mode read-only and ends with the plan', async () => {
    script([
      {
        calls: [
          { name: 'write_file', args: { path: 'a', content: '' } },
          { name: 'run_command', args: { command: 'npm install' } },
          { name: 'run_command', args: { command: 'git log -3' } },
        ],
      },
      { calls: [{ name: 'submit_plan', args: { plan: '1. Do it' } }] },
    ])
    const { chats, c } = await agentChat('plan')
    await chats.send(c, 'plan it')
    expect(offeredTools(0)).toEqual(
      expect.arrayContaining(['submit_plan', 'read_file', 'run_command']),
    )
    expect(offeredTools(0)).not.toContain('write_file')
    expect(offeredTools(0)).not.toContain('edit_file')
    expect(toolItems(chats, c.id).map((i) => i.status)).toEqual(['error', 'denied', 'done', 'done'])
    const variant = lastRun(chats, c.id)
    expect(variant?.run).toMatchObject({ status: 'plan_ready', plan: '1. Do it' })
    expect(variant?.content).toBe('1. Do it')
    expect(invoked('ws_write')).toHaveLength(0)
    expect(invoked('proc_run')).toHaveLength(1)
  })

  it('runs independent reads in parallel and edits with fuzzy matching', async () => {
    script([
      {
        calls: [
          { name: 'read_file', args: { path: 'src/a.ts' } },
          { name: 'list_dir', args: {} },
        ],
      },
      {
        calls: [
          { name: 'edit_file', args: { path: 'src/a.ts', old_string: '  one', new_string: 'two' } },
        ],
      },
    ])
    let inFlight = 0
    let peak = 0
    const base = vi.mocked(invoke).getMockImplementation()
    vi.mocked(invoke).mockImplementation(async (cmd, args) => {
      inFlight++
      peak = Math.max(peak, inFlight)
      await new Promise((r) => setTimeout(r, 5))
      inFlight--
      return base?.(cmd, args)
    })
    const { chats, c } = await agentChat('auto')
    await chats.send(c, 'edit')
    vi.mocked(invoke).mockImplementation(base ?? (async () => null))
    expect(peak).toBeGreaterThanOrEqual(2)
    expect(toolItems(chats, c.id).at(-1)?.result).toBe(
      'Edited src/a.ts. Matched ignoring whitespace.',
    )
    expect(invoked('ws_write').at(-1)?.[1]).toMatchObject({ content: 'two\n', expectedMtime: 1 })
  })

  it('asks before repeating the same call a third time, even in auto mode', async () => {
    const same = { calls: [{ name: 'read_file', args: { path: 'missing' } }] }
    script([same, same, same])
    const { chats, plugins, c } = await agentChat('auto')
    const sending = chats.send(c, 'go')
    const id = await approveNext(plugins)
    expect(toolItems(chats, c.id)).toHaveLength(3)
    expect(toolItems(chats, c.id)[2]?.approval?.reasons).toEqual([
      'Same call several times in a row',
    ])
    plugins.answer(id, 'deny', 'stop looping')
    await sending
    expect(lastRun(chats, c.id)?.run?.status).toBe('done')
  })

  it('offers tools from other enabled plugins without host-only context', async () => {
    script([{ calls: [{ name: 'current_time', args: {} }] }])
    const { chats, plugins, c } = await agentChat('manual')
    await chats.send(c, 'what time is it')
    expect(offeredTools(0)).not.toContain('current_time')
    expect(toolItems(chats, c.id)[0]).toMatchObject({ status: 'error' })

    await plugins.setEnabled('simplellm.example', true)
    const tool = plugins.tools['current_time']?.spec
    if (!tool) throw new Error('current_time is not registered')
    const spy = vi.spyOn(tool, 'run')
    script([{ calls: [{ name: 'current_time', args: {} }] }])
    await chats.send(c, 'and now')
    expect(offeredTools(0)).toContain('current_time')
    expect(plugins.pending).toEqual({})
    expect(toolItems(chats, c.id)[0]?.status).toBe('done')
    expect(Object.keys(spy.mock.calls[0]?.[1] ?? {}).toSorted()).toEqual([
      'folders',
      'output',
      'plan',
      'root',
      'signal',
      'todos',
      'tools',
    ])
  })

  it('summarizes earlier turns when the context gets close to the limit', async () => {
    vi.mocked(completeChat).mockResolvedValueOnce('Read src/a.ts; it has one line.')
    script([
      { calls: [{ name: 'read_file', args: { path: 'src/a.ts' } }], prompt: 500 },
      { calls: [{ name: 'list_dir', args: {} }], prompt: 30_000 },
      { text: 'All done' },
    ])
    const { chats, c } = await agentChat('auto')
    await chats.send(c, 'look around')
    expect(lastRun(chats, c.id)?.usage).toEqual({ prompt: 30_500, completion: 2 })

    const run = lastRun(chats, c.id)?.run
    expect(run).toMatchObject({ summary: 'Read src/a.ts; it has one line.', summaryTurn: 1 })
    const request = vi
      .mocked(completeChat)
      .mock.calls.map(([, body]) => body.messages[0]?.content)
      .find((content) => typeof content === 'string' && content.includes('[call '))
    expect(request).toContain('[call read_file]')
    expect(request).toContain('1\tone')
    const sent = bodies[2]?.messages ?? []
    expect(sent.some((m) => m.content === `${SUMMARY_PREFIX}Read src/a.ts; it has one line.`)).toBe(
      true,
    )
    expect(sent.some((m) => m.role === 'tool')).toBe(false)
    expect(lastRun(chats, c.id)?.content).toBe('All done')
  })

  it('compacts a chat on request, and the next run starts from the summary', async () => {
    script([{ calls: [{ name: 'read_file', args: { path: 'src/a.ts' } }] }, { text: 'It is one' }])
    const { chats, c } = await agentChat('auto')
    await expect(chats.compact(c)).rejects.toThrow('Nothing to compact')
    await chats.send(c, 'look around')
    vi.mocked(completeChat).mockResolvedValueOnce('Read src/a.ts.')
    await chats.compact(c)
    expect(chats.isRunning(c.id)).toBe(false)
    expect(lastRun(chats, c.id)?.run).toMatchObject({ summary: 'Read src/a.ts.', summaryTurn: 1 })
    await expect(chats.compact(c)).rejects.toThrow('Nothing to compact')

    script([{ text: 'Continuing' }])
    await chats.send(c, 'go on')
    expect(bodies[0]?.messages.slice(1)).toEqual([
      { role: 'user', content: 'look around' },
      { role: 'assistant', content: `${SUMMARY_PREFIX}Read src/a.ts.` },
      { role: 'user', content: 'go on' },
    ])
  })

  it('leaves the chat as it was when compacting is stopped or fails', async () => {
    script([{ text: 'Hi' }])
    const { chats, c } = await agentChat('auto')
    await chats.send(c, 'hello')
    vi.mocked(completeChat).mockRejectedValueOnce(new Error('Offline'))
    await expect(chats.compact(c)).rejects.toThrow('Offline')
    vi.mocked(completeChat).mockImplementationOnce(async () => {
      chats.stop(c.id)
      throw new Error('Aborted')
    })
    await chats.compact(c)
    expect(lastRun(chats, c.id)?.run?.summary).toBeUndefined()
    expect(chats.isRunning(c.id)).toBe(false)
    expect(chats.compacting.size).toBe(0)
  })

  it('compacts a full chat before the next run starts', async () => {
    script([{ text: 'Hi', prompt: 30_000 }])
    const { chats, c } = await agentChat('auto')
    await chats.send(c, 'hello')
    vi.mocked(completeChat).mockResolvedValueOnce('Greeted the user.')
    script([{ text: 'Continuing' }])
    await chats.send(c, 'go on')
    const first = chats.messages[c.id]?.[1]
    expect(first && activeVariant(first).run?.summary).toBe('Greeted the user.')
    expect(bodies[0]?.messages).toContainEqual({
      role: 'assistant',
      content: `${SUMMARY_PREFIX}Greeted the user.`,
    })
  })

  it('stops a run that is waiting for approval', async () => {
    script([{ calls: [{ name: 'write_file', args: { path: 'a', content: '' } }] }])
    const { chats, plugins, c } = await agentChat('manual')
    const sending = chats.send(c, 'go')
    await approveNext(plugins)
    chats.stop(c.id)
    await sending
    expect(plugins.pending).toEqual({})
    expect(lastRun(chats, c.id)?.run?.status).toBe('stopped')
    expect(toolItems(chats, c.id)[0]).toMatchObject({ status: 'error' })
    expect(toolItems(chats, c.id)[0]?.approval).toBeUndefined()
  })

  it('runs a mode from any plugin, without a folder or file tools', async () => {
    const plugins = usePlugins()
    const manifest = {
      id: 'test.mode',
      name: 'Echo',
      version: '1.0.0',
      host: '^1.1.0',
      permissions: ['model', 'workspace:read'],
      contributes: { modes: [{ id: 'echo', label: 'Echo' }] },
    }
    const code = `exports.activate = (ctx) => ctx.modes.register({ id: 'echo', async run(run) {
      const names = (await run.tools.list()).map((t) => t.name)
      run.write('tools: ' + names.join() + '; ')
      run.write((await run.messages()).at(-1).content)
    } })`
    plugins.plugins.push(workerPlugin(parseManifest(JSON.stringify(manifest)), code))
    await plugins.setEnabled('test.mode', true, true)
    const chats = useChats()
    const c = chats.create({ mode: 'echo' })
    expect(c).toMatchObject({ mode: 'agent', agent: { mode: 'echo' } })
    await chats.send(c, 'hello')
    expect(lastRun(chats, c.id)).toMatchObject({
      content: 'tools: ; hello',
      run: { status: 'done' },
    })
    expect(invoked('snapshot_track')).toHaveLength(0)
  })

  it("applies the caller's permissions and the chat's mode to nested tool calls", async () => {
    const plugins = usePlugins()
    const code = `exports.activate = (ctx) => ctx.tools.register({
      name: 'nested', description: '', effect: 'none',
      parameters: { type: 'object', properties: {} },
      run: async (args, tool) => (await tool.tools.call('write_file', { path: 'a', content: '' })).result,
    })`
    const add = async (id: string, permissions: string[]) => {
      const manifest = { id, name: id, version: '1.0.0', host: '^1.1.0', permissions }
      plugins.plugins.push(workerPlugin(parseManifest(JSON.stringify(manifest)), code))
      await plugins.setEnabled(id, true, true)
    }
    const turn = [{ calls: [{ name: 'nested', args: {} }] }]
    const { chats, c } = await agentChat('manual')

    await add('test.weak', [])
    script(turn)
    await chats.send(c, 'go')
    expect(toolItems(chats, c.id)[1]).toMatchObject({ name: 'write_file', status: 'error' })
    expect(toolItems(chats, c.id)[1]?.result).toContain('Unknown tool')

    await plugins.setEnabled('test.weak', false)
    await add('test.strong', ['workspace:write'])
    script(turn)
    const sending = chats.send(c, 'go')
    plugins.answer(await approveNext(plugins), 'deny')
    await sending
    expect(toolItems(chats, c.id)[1]).toMatchObject({ name: 'write_file', status: 'denied' })
    expect(invoked('ws_write')).toHaveLength(0)
  })

  it("works in all folders of the chat's project and reverts each", async () => {
    script([
      {
        calls: [
          { name: 'write_file', args: { path: 'api/b.txt', content: 'hi' } },
          { name: 'write_file', args: { path: 'b.txt', content: 'hi' } },
          { name: 'run_command', args: { command: 'npm test', folder: 'api' } },
          { name: 'run_command', args: { command: 'npm test' } },
          { name: 'run_command', args: { command: 'npm test', folder: 'web' } },
          { name: 'read_skill', args: { name: 'review' } },
        ],
      },
    ])
    const { chats } = await agentChat('auto')
    const project = {
      id: 'p1',
      name: 'Shop',
      instructions: '',
      workspaceId: null,
      folders: ['/work/app', '/work/api'],
    }
    useProjects().projects.push(project)
    const c = chats.create({ mode: 'agent', projectId: 'p1' })
    expect(c.agent?.permission).toBe('auto')
    await chats.send(c, 'go')

    const items = toolItems(chats, c.id)
    expect(items.map((i) => i.status)).toEqual(['done', 'done', 'done', 'done', 'error', 'done'])
    expect(items[0]?.result).toBe('Wrote api/b.txt')
    expect(items[1]?.result).toBe('Wrote app/b.txt')
    expect(items[5]?.result).toBe('Skill folder: /home/skills/review\n\nBe kind.')
    expect(invoked('ws_write').map(([, args]) => args)).toMatchObject([
      { root: '/work/api', path: 'b.txt' },
      { root: '/work/app', path: 'b.txt' },
    ])
    expect(invoked('proc_run').map(([, args]) => args)).toMatchObject([
      { root: '/work/api' },
      { root: '/work/app' },
    ])
    expect(lastRun(chats, c.id)?.run?.changes).toEqual(['app/src/a.ts', 'api/src/a.ts'])

    await chats.revert(c, chats.messages[c.id]?.at(-1)?.id ?? '')
    expect(invoked('snapshot_revert').map(([, args]) => args)).toEqual([
      { id: c.id, root: '/work/app', from: SNAPSHOT, files: ['src/a.ts'] },
      { id: `${c.id}-1`, root: '/work/api', from: SNAPSHOT, files: ['src/a.ts'] },
    ])
  })

  it('loads the skills and files a message names before the first model turn', async () => {
    script([{ text: 'Done' }])
    const { chats, c } = await agentChat('auto')
    await chats.send(c, '/review and /init, see @src/a.ts and @someone')
    expect(toolItems(chats, c.id).map((i) => [i.name, i.args, i.status])).toEqual([
      ['read_skill', '{"name":"review"}', 'done'],
      ['read_skill', '{"name":"init"}', 'done'],
      ['read_file', '{"path":"src/a.ts"}', 'done'],
      ['list_dir', '{"path":"someone"}', 'done'],
    ])
    const [call, ...results] = bodies[0]?.messages.slice(-5) ?? []
    expect(call).toMatchObject({ role: 'assistant', tool_calls: [{}, {}, {}, {}] })
    expect(results.map((r) => r.content)).toEqual([
      expect.stringContaining('Be kind.'),
      expect.stringContaining('# Init'),
      '1\tone',
      'src/',
    ])
  })

  it('asks before loading a mentioned secret', async () => {
    script([])
    const { chats, plugins, c } = await agentChat('manual')
    const sending = chats.send(c, 'read @.env')
    await approveNext(plugins)
    expect(toolItems(chats, c.id)[0]?.approval?.reasons).toEqual(['Sensitive file'])
    expect(bodies).toHaveLength(0)
    chats.stop(c.id)
    await sending
  })

  it('sends attached images to the model', async () => {
    script([{ text: 'Done' }])
    const { chats, c } = await agentChat('auto')
    await chats.send(c, 'match this', [{ name: 'a.png', dataUrl: 'data:image/png;base64,AA' }])
    expect(bodies[0]?.messages.at(-1)?.content).toContainEqual({
      type: 'image_url',
      image_url: { url: 'data:image/png;base64,AA' },
    })
  })

  it('still reverts runs saved with a single checkpoint', async () => {
    script([])
    const { chats, c } = await agentChat('auto')
    await chats.send(c, 'go')
    const run = lastRun(chats, c.id)?.run
    if (!run) throw new Error('No run')
    delete run.checkpoints
    Object.assign(run, { snapshot: SNAPSHOT, changes: ['old.ts'] })
    await chats.revert(c, chats.messages[c.id]?.at(-1)?.id ?? '')
    expect(invoked('snapshot_revert')[0]?.[1]).toEqual({
      id: c.id,
      root: '/work',
      from: SNAPSHOT,
      files: ['old.ts'],
    })
  })

  it('refuses to run while the plugin is disabled', async () => {
    script([])
    const chats = useChats()
    const c = chats.create({ mode: 'agent' })
    await chats.send(c, 'go')
    expect(lastRun(chats, c.id)?.error).toBe('Enable Agent in Settings')
  })

  it('works in a temporary folder until the user chooses one, and deletes it with the chat', async () => {
    const write = writeFile('a.txt')
    script([{ calls: [write] }, { text: 'Done' }, { calls: [write] }])
    const { chats, c } = await agentChat('auto')
    if (c.agent) c.agent.root = ''
    await chats.send(c, 'go')
    await chats.addFolder(c, '/work')
    await chats.send(c, 'again')
    expect(invoked('ws_write').map(([, args]) => args)).toMatchObject([
      { root: TEMP.folder, path: 'a.txt' },
      { root: '/work', path: 'a.txt' },
    ])
    const systems = [bodies[0], bodies[2]].map((b) => JSON.stringify(b?.messages[0]))
    expect(systems[0]).toContain('this one is temporary')
    expect(systems[1]).not.toContain('this one is temporary')
    await chats.remove(c.id)
    expect(invoked('temp_delete').map(([, args]) => args)).toEqual([{ id: c.id }])
  })

  it('writes to the scratchpad without asking, but not next to it', async () => {
    const pad = TEMP.scratchpad
    script([{ calls: [writeFile(`${pad}/a.txt`), writeFile(`${pad}/../b.txt`)] }])
    const { chats, plugins, c } = await agentChat('manual')
    const sending = chats.send(c, 'go')
    await approveNext(plugins)
    expect(toolItems(chats, c.id).map((i) => [i.status, i.result])).toEqual([
      ['done', `Wrote ${pad}/a.txt`],
      ['awaiting', undefined],
    ])
    expect(invoked('ws_write').map(([, args]) => args)).toMatchObject([
      { root: pad, path: 'a.txt' },
    ])
    expect(JSON.stringify(bodies[0]?.messages[0])).toContain(`Scratchpad: ${pad}`)
    chats.stop(c.id)
    await sending
  })
})
