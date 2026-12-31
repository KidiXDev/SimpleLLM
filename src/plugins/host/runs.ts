import type {
  PluginManifest,
  PluginPermission,
  RunContext,
  ToolCall,
  ToolContext,
  ToolOutcome,
} from '@plugins/sdk'
import { invoke } from '@tauri-apps/api/core'

import { errorText } from '@/lib/notify'
import {
  completeChat,
  streamChat,
  type ApiMessage,
  type Endpoint,
  type StreamEvent,
  type ToolDef,
} from '@/lib/openai'
import { buildMessages, estimateTokens, fitToolResults, type PromptContext } from '@/lib/prompt'
import { WEB_SEARCH } from '@/lib/tools'
import {
  activeVariant,
  chatMessage,
  newId,
  type AgentRun,
  type Checkpoint,
  type Conversation,
  type Effect,
  type Message,
  type ToolItem,
  type Variant,
} from '@/lib/types'
import { addUsage } from '@/lib/usage'
import { HOST, usePlugins } from '@/stores/plugins'
import { useProjects } from '@/stores/projects'
import { useSettings } from '@/stores/settings'

import type { FileChange } from './changes'
import { createWorkspace, type Workspace } from './folders'
import {
  decide,
  offered,
  REQUIRED_PERMISSION,
  validateArgs,
  type PermissionRequest,
} from './policy'
import { mentionedPaths, slashNames } from './references'
import { openWorkspace } from './temp'
import {
  LIST_DIR,
  listWorkspace,
  READ_FILE,
  READ_SKILL,
  readText,
  type HostToolContext,
  type HostToolSpec,
} from './tools'

export interface RunInput {
  conversation: Conversation
  history: Message[]
  variant: Variant
  endpoint: Endpoint
  context: PromptContext
  budget: number
  /** Tokens in the context from which it is summarized. */
  compactAt: number
  signal: AbortSignal
  /** Saves `message`, or the one that holds this run. */
  persist: (message?: Message) => Promise<void>
}

const HARD_STEP_LIMIT = 200
const MAX_RESULT_CHARS = 30_000
const REPEAT_LIMIT = 3
const MAX_MENTIONS = 20
const MIN_TURNS_TO_COMPACT = 2
const MAX_TRANSCRIPT_RESULT = 2_000
const SUMMARY_REQUEST =
  "The transcript above is about to be cut to save context. Write a summary that lets you continue the task without it: the user's request and constraints, what you did, files read and changed with key details, commands run and their outcome, decisions made, open problems, and the next steps. Be concise but keep every detail needed to continue. Reply with the summary only."

/** Plain-text transcript, so summarizing works with providers that reject tool messages without tools. */
function transcript(messages: ApiMessage[]): string {
  return messages
    .map((m) => {
      const text =
        typeof m.content === 'string'
          ? m.content
          : (m.content ?? []).map((p) => (p.type === 'text' ? p.text : '[image]')).join('\n')
      if (m.role === 'tool') return `[tool result]\n${text.slice(0, MAX_TRANSCRIPT_RESULT)}`
      const calls =
        m.role === 'assistant'
          ? (m.tool_calls ?? []).map((tc) => `[call ${tc.function.name}] ${tc.function.arguments}`)
          : []
      return [`[${m.role}]`, text, ...calls].filter(Boolean).join('\n')
    })
    .join('\n\n')
}

async function summarize(
  { conversation, endpoint, signal }: Pick<RunInput, 'conversation' | 'endpoint' | 'signal'>,
  messages: ApiMessage[],
): Promise<string> {
  const content = `${transcript(messages)}\n\n${SUMMARY_REQUEST}`
  const body = { model: conversation.model ?? '', messages: [{ role: 'user' as const, content }] }
  const summary = (await completeChat(endpoint, body, signal)).trim()
  if (!summary) throw new Error('Empty summary')
  return summary
}

const lastTurn = (run: AgentRun) => Math.max(-1, ...run.items.map((i) => i.turn))
const latestRun = (history: Message[]) =>
  history.findLastIndex((m) => activeVariant(m).run?.items.length)

/** Replaces the chat up to its last run with a summary in the model's context. */
export async function compactHistory(
  input: Pick<
    RunInput,
    'conversation' | 'history' | 'endpoint' | 'context' | 'budget' | 'signal' | 'persist'
  >,
): Promise<void> {
  const { history, context, budget } = input
  const end = latestRun(history)
  const message = history[end]
  const run = message && activeVariant(message).run
  if (!run || (run.summary && (run.summaryTurn ?? -1) >= lastTurn(run))) {
    throw new Error('Nothing to compact')
  }
  const build = () =>
    fitToolResults(buildMessages(context, history.slice(0, end + 1), undefined, budget), budget)
  run.summary = await summarize(input, build())
  run.summaryTurn = lastTurn(run)
  run.context = estimateTokens(build())
  await input.persist(message)
}

const errorResult = (message: string) => JSON.stringify({ error: message })

const cap = (text: string) =>
  text.length > MAX_RESULT_CHARS
    ? `${text.slice(0, MAX_RESULT_CHARS)}\n[Truncated at ${MAX_RESULT_CHARS} characters]`
    : text

const FOLDER_EFFECTS = new Set<Effect>(['read', 'write', 'exec'])

const EFFECT_REQUESTS: Record<Effect, PermissionRequest[]> = {
  none: [],
  read: [{ kind: 'read' }],
  write: [{ kind: 'edit', rule: 'edit' }],
  exec: [{ kind: 'bash' }],
  network: [{ kind: 'web' }],
}

/** The text of the last turn that has any: the run's answer. */
function finalText(run: AgentRun): string {
  const texts = run.items.filter((i) => i.type === 'text' && i.text.trim())
  const last = texts.at(-1)?.turn
  return texts
    .filter((i) => i.turn === last)
    .map((i) => (i.type === 'text' ? i.text : ''))
    .join('')
}

/** Runs saved before projects could have several folders keep a single checkpoint. */
const savedCheckpoints = (c: Conversation, run: AgentRun): Checkpoint[] | undefined =>
  run.checkpoints ??
  (run.snapshot && c.agent?.root
    ? [{ id: c.id, root: c.agent.root, tree: run.snapshot, files: run.changes ?? [] }]
    : undefined)

/** Checkpoints of the folders before the run, so its file changes can be reverted. */
async function takeCheckpoints(c: Conversation, workspace: Workspace, run: AgentRun) {
  if (c.private) return
  run.checkpoints = savedCheckpoints(c, run) ?? []
  if (run.checkpoints.length) return
  for (const [i, { path: root }] of workspace.folders.entries()) {
    const id = i ? `${c.id}-${i}` : c.id
    try {
      const tree = await invoke<string>('snapshot_track', { id, root })
      run.checkpoints.push({ id, root, tree, files: [] })
    } catch (e) {
      console.warn('Snapshot unavailable', e)
    }
  }
}

async function collectChanges(workspace: Workspace, run: AgentRun) {
  const changes: string[] = []
  const counts: AgentRun['counts'] = {}
  for (const checkpoint of run.checkpoints ?? []) {
    const { id, root, tree: from } = checkpoint
    const folder = workspace.folders.find((f) => f.path === root)
    const show = (path: string) => (folder ? workspace.show(folder, path) : path)
    try {
      const { tree, files } = await invoke<{ tree: string; files: FileChange[] }>(
        'snapshot_changes',
        { id, root, from },
      )
      checkpoint.after = tree
      checkpoint.files = files.map((f) => f.path)
      for (const { path, added, removed } of files) counts[show(path)] = { added, removed }
    } catch (e) {
      console.warn('Could not list changes', e)
    }
    changes.push(...checkpoint.files.map(show))
  }
  run.changes = changes
  run.counts = counts
  if (changes.length) run.reverted = false
}

export async function runMode(input: RunInput): Promise<void> {
  const plugins = usePlugins()
  const settings = useSettings()
  const { conversation: c, variant, signal } = input
  const modeId = c.agent?.mode ?? ''
  const mode = plugins.modes[modeId]
  const modePlugin = mode && plugins.byId(mode.pluginId)
  if (!modePlugin)
    throw new Error(`Enable ${plugins.modeInfo(modeId)?.label ?? modeId} in Settings`)
  const { manifest } = modePlugin
  const inFolders = plugins.modeInfo(modeId)?.folder
  const workspace = inFolders ? await openWorkspace(c) : createWorkspace([])
  const { root, folders } = workspace

  // chats.update replaces c.agent, and the user may switch modes mid-run.
  const permission = () => c.agent?.permission ?? 'manual'
  variant.run ??= { permission: permission(), status: 'running', items: [] }
  const run = variant.run
  run.status = 'running'
  run.permission = permission()
  run.startedAt = Date.now()

  const search = settings.chatOptions(c).webSearch ? await settings.webSearchConfig() : null
  const maxSteps = Math.min(Number(plugins.setting(manifest.id, 'maxSteps')) || 50, HARD_STEP_LIMIT)
  const timeout = Number(plugins.setting(manifest.id, 'commandTimeout')) || 120
  const rules = await plugins.loadRules(c)
  const reads = new Map<string, number>()
  const recent: string[] = []
  let turn = lastTurn(run)
  let steps = 0
  let lastPrompt = run.context ?? 0
  let canCompact = true
  if (root) await takeCheckpoints(c, workspace, run)
  const skills = root
    ? await plugins.skillsFor(
        modeId,
        folders.map((f) => f.path),
      )
    : []

  function requirePermission(needed: PluginPermission) {
    if (!manifest.permissions.includes(needed)) {
      throw new Error(`${manifest.name} needs the ${needed} permission`)
    }
  }

  const available = (caller: PluginManifest) =>
    Object.values(plugins.tools).filter(({ pluginId, spec }) => {
      // Host tools act for the plugin that calls them; other tools need their own plugin's permission.
      const owner = pluginId === HOST ? caller : plugins.byId(pluginId)?.manifest
      if (!root && FOLDER_EFFECTS.has(spec.effect)) return false
      const needed = REQUIRED_PERMISSION[spec.effect]
      if (!owner || (needed && !owner.permissions.includes(needed))) return false
      if (spec.name === WEB_SEARCH && !search) return false
      if (spec.name === READ_SKILL && !skills.length) return false
      return offered(permission(), spec.effect)
    })

  function append(t: number, e: StreamEvent) {
    const type = e.type === 'content' ? 'text' : 'reasoning'
    const last = run.items.at(-1)
    if (last && last.turn === t && last.type === type) last.text += e.text
    else run.items.push({ id: newId(), turn: t, type, text: e.text })
  }

  async function modelTurn(request: { system: string; tools: string[] }) {
    requirePermission('model')
    const defs: ToolDef[] = available(manifest)
      .filter((t) => request.tools.includes(t.spec.name))
      .map(({ spec }) => ({
        type: 'function',
        function: {
          name: spec.name,
          description: spec.description,
          parameters: { ...spec.parameters },
        },
      }))
    const context = { ...input.context, preamble: request.system }
    const build = (budget: number) =>
      fitToolResults(buildMessages(context, input.history, variant, budget), budget)
    let messages = build(input.budget)
    const size = Math.max(lastPrompt, estimateTokens(build(Infinity)))
    const due = turn - (run.summaryTurn ?? -1) >= MIN_TURNS_TO_COMPACT
    if (canCompact && due && size >= input.compactAt) {
      await compact(messages)
      messages = build(input.budget)
    }
    const t = ++turn
    const result = await streamChat(
      input.endpoint,
      {
        model: c.model ?? '',
        messages,
        ...settings.chatOptions(c).params,
        ...(defs.length ? { tools: defs } : {}),
      },
      signal,
      (e) => append(t, e),
    )
    if (result.usage) {
      lastPrompt = result.usage.prompt
      variant.usage = addUsage(variant.usage, result.usage)
    }
    run.context = result.usage
      ? result.usage.prompt + result.usage.completion
      : estimateTokens(messages)
    await input.persist()
    return {
      toolCalls: result.toolCalls.map((tc) => ({
        id: tc.id || newId(),
        name: tc.function.name,
        args: tc.function.arguments,
      })),
      finishReason: result.finishReason,
    }
  }

  async function compact(messages: ApiMessage[]) {
    try {
      run.summary = await summarize(input, messages)
      run.summaryTurn = turn
      lastPrompt = 0
      await input.persist()
    } catch (e) {
      if (signal.aborted) throw e
      // Pruning still keeps the request within budget; don't retry on every turn.
      canCompact = false
      console.warn('Could not summarize the run', e)
    }
  }

  /** Runs before the first turn, so a chat that is already full does not start by losing messages. */
  async function compactEarlier() {
    const message = input.history[latestRun(input.history)]
    const used = message && activeVariant(message).run?.context
    if (run.summary || !used || used < input.compactAt) return
    try {
      await compactHistory(input)
    } catch (e) {
      if (signal.aborted) throw e
      console.warn('Could not summarize the chat', e)
    }
  }

  function requestsFor(spec: HostToolSpec, args: Record<string, unknown>, key: string) {
    const requests = spec.requests?.(args, workspace) ?? EFFECT_REQUESTS[spec.effect]
    const previous = recent.slice(-(REPEAT_LIMIT - 1))
    recent.push(key)
    const looping = previous.length === REPEAT_LIMIT - 1 && previous.every((k) => k === key)
    return looping
      ? [...requests, { kind: 'repeat' as const, reason: 'Same call several times in a row' }]
      : requests
  }

  async function execute(
    item: ToolItem,
    caller: PluginManifest,
  ): Promise<{ status: ToolItem['status']; result: string }> {
    const entry = available(caller).find((t) => t.spec.name === item.name)
    if (!entry) return { status: 'error', result: errorResult(`Unknown tool: ${item.name}`) }
    const parsed = validateArgs(entry.spec.parameters, item.args)
    if ('error' in parsed) return { status: 'error', result: errorResult(parsed.error) }
    let requests: PermissionRequest[]
    try {
      requests = requestsFor(entry.spec, parsed.value, `${item.name}:${item.args}`)
    } catch (e) {
      return { status: 'error', result: errorResult(errorText(e)) }
    }
    const verdict = decide(permission(), requests, rules)
    if (verdict.decision === 'deny') {
      const reason = verdict.reasons.join('. ')
      return { status: 'denied', result: JSON.stringify({ denied: true, reason }) }
    }
    if (verdict.decision === 'ask') {
      item.status = 'awaiting'
      item.approval = { reasons: verdict.reasons, always: !!verdict.always }
      await input.persist()
      const { answer, feedback } = await plugins.ask(item.id, signal)
      delete item.approval
      if (answer === 'deny') {
        const reason = feedback
          ? `The user denied this and said: ${feedback}`
          : 'The user denied this'
        return { status: 'denied', result: JSON.stringify({ denied: true, reason }) }
      }
      if (answer === 'always') {
        for (const rule of verdict.always ?? []) await plugins.addRule(c, rule)
      }
      item.status = 'running'
    }
    try {
      const base: ToolContext = {
        root,
        folders,
        signal,
        output: (chunk) => (item.result = (item.result ?? '') + chunk),
        todos: async (list) => void (run.todos = list),
        plan: (markdown) => (run.plan = markdown),
        tools: {
          call: (name, args) =>
            call(
              { id: newId(), name, args: JSON.stringify(args) },
              plugins.byId(entry.pluginId)?.manifest ?? caller,
            ),
        },
      }
      // Plugin tools get only the public context: no read tracking or search API key.
      const context =
        entry.pluginId === HOST
          ? { ...base, callId: item.id, workspace, skills, reads, timeout, search }
          : base
      const result = await entry.spec.run(parsed.value, context as HostToolContext)
      return { status: 'done', result: cap(result) }
    } catch (e) {
      if (signal.aborted) throw e
      return { status: 'error', result: errorResult(errorText(e)) }
    }
  }

  async function call(toolCall: ToolCall, caller: PluginManifest): Promise<ToolOutcome> {
    if (++steps > maxSteps) throw new Error(`Stopped after ${maxSteps} steps`)
    const effect = plugins.tools[toolCall.name]?.spec.effect ?? 'none'
    run.items.push({ ...toolCall, turn, type: 'tool', effect, status: 'running' })
    const item = run.items.at(-1) as ToolItem
    try {
      const { status, result } = await execute(item, caller)
      item.status = status
      item.result = result
      return { ok: status === 'done', result }
    } catch (e) {
      item.status = 'error'
      item.result = errorResult(signal.aborted ? 'Stopped' : errorText(e))
      delete item.approval
      throw e
    } finally {
      await input.persist()
    }
  }

  /** Loads the skills and files the user's message names, as if the model had asked for them. */
  async function loadReferences() {
    const last = input.history.at(-1)
    if (!root || !last || run.items.length) return
    if (!manifest.permissions.includes('workspace:read')) return
    const text = activeVariant(last).content
    const calls = slashNames(text)
      .filter((name) => skills.some((s) => s.name === name))
      .map((name) => ({ name: READ_SKILL, args: { name } as Record<string, string> }))
    for (const path of mentionedPaths(text).slice(0, MAX_MENTIONS)) {
      if ((await rt.readFile(path)) !== null) calls.push({ name: READ_FILE, args: { path } })
      else if ((await rt.listDir(path, 1)).length) calls.push({ name: LIST_DIR, args: { path } })
    }
    if (!calls.length) return
    turn++
    await Promise.all(
      calls.map(({ name, args }) =>
        call({ id: newId(), name, args: JSON.stringify(args) }, manifest),
      ),
    )
  }

  const rt: RunContext = {
    signal,
    root,
    folders,
    temporary: !!root && !useProjects().foldersOf(c).length,
    scratchpad: workspace.scratchpad?.path ?? '',
    permission: async () => permission(),
    messages: async () => input.history.map(chatMessage),
    async readFile(path) {
      requirePermission('workspace:read')
      try {
        const target = workspace.locate(path)
        return (await readText(target.folder.path, target.path)).content
      } catch {
        return null
      }
    },
    async listDir(path, depth) {
      requirePermission('workspace:read')
      return listWorkspace(workspace, path, depth).then(
        (l) => l.entries,
        () => [],
      )
    },
    async skills() {
      requirePermission('workspace:read')
      return skills.map(({ name, description, automatic }) => ({ name, description, automatic }))
    },
    write(text) {
      if (run.items.at(-1)?.type !== 'text') turn++
      append(turn, { type: 'content', text })
    },
    model: { turn: modelTurn },
    tools: {
      list: async () =>
        available(manifest).map(({ spec }) => ({ name: spec.name, effect: spec.effect })),
      call: (toolCall) => call(toolCall, manifest),
    },
    finish: (status) => void (run.status = status),
  }

  try {
    await compactEarlier()
    await loadReferences()
    await mode.spec.run(rt)
    if (run.status === 'running') run.status = 'done'
  } catch (e) {
    run.status = signal.aborted ? 'stopped' : 'error'
    throw e
  } finally {
    run.permission = permission()
    run.elapsed = (run.elapsed ?? 0) + Date.now() - run.startedAt
    variant.content = finalText(run) || run.plan || ''
    if (root) await collectChanges(workspace, run)
  }
}

/** Restores the files a run changed to how they were before it started. */
export async function revertRun(c: Conversation, run: AgentRun): Promise<void> {
  const changed = (savedCheckpoints(c, run) ?? []).filter(({ files }) => files.length)
  if (!changed.length) return
  for (const { id, root, tree, files } of changed) {
    await invoke('snapshot_revert', { id, root, from: tree, files })
  }
  run.reverted = true
}

export const deleteSnapshots = (conversationId: string) =>
  invoke('snapshot_delete', { id: conversationId })
