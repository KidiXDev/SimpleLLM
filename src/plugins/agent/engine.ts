import type { Permission } from '@/lib/types'
import type { RunContext, ToolCall } from '@/plugins/sdk'

export const SUBMIT_PLAN = 'submit_plan'
export const UPDATE_TODOS = 'update_todos'

const MAX_INSTRUCTION_CHARS = 20_000
const MAX_TREE_ENTRIES = 80
const INSTRUCTION_FILES = ['AGENTS.md', 'CLAUDE.md']

function platform(): { os: string; shell: string } {
  const ua = navigator.userAgent
  if (ua.includes('Windows')) return { os: 'Windows', shell: 'cmd.exe' }
  return { os: ua.includes('Mac') ? 'macOS' : 'Linux', shell: 'sh' }
}

const MODE_RULES: Record<Permission, string> = {
  auto: 'File changes and commands run without asking, except risky commands and paths outside the folder.',
  manual:
    'The user approves each file change and each command that is not read-only. If they deny one, read their reason, adjust, and do not retry the same call.',
  plan: `You are in plan mode. You can read, search and run read-only commands such as ls, cat, grep and git log, but you cannot change anything. Investigate until you understand the task, then call ${SUBMIT_PLAN} once with a concise, numbered plan in Markdown that names the files to change. Do not attempt edits.`,
}

const GUIDELINES = `# How to work
- Be concise. Do the work instead of describing what you would do.
- Understand before changing: use glob, grep and read_file to find the relevant code and its conventions. Mimic the existing style, libraries and patterns; do not assume a library is available without checking.
- Call independent tools in parallel in one turn, such as several read_file or grep calls.
- Use the dedicated tools instead of shell equivalents: read_file, not cat; grep, not grep or rg in the shell; glob, not find; edit_file, not sed.
- Read a file before editing it. Keep edits minimal and focused on the task. Do not add comments that only restate the code.
- After changing code, verify it: run the project's tests, type checker or linter if they exist. Fix what you broke.
- Commands must not need input. Never run long-lived servers or watchers; they are stopped when the command ends.
- Never commit, push, or change git history unless the user asks. Never undo changes you did not make.
- Never read or print secrets such as .env files unless the task needs it.
- For tasks with three or more steps, keep a todo list with ${UPDATE_TODOS} and update it as you go.
- When done, reply with a short summary: what changed (with file paths), how you verified it, and anything left to do.`

interface Environment {
  root: string
  git: boolean
  tree: string[]
  instructions: { file: string; text: string } | null
}

export function systemPrompt(env: Environment, permission: Permission) {
  const { os, shell } = platform()
  const tree =
    env.tree.slice(0, MAX_TREE_ENTRIES).join('\n') +
    (env.tree.length > MAX_TREE_ENTRIES ? '\n…' : '')
  return [
    "You are an autonomous software engineering agent. You complete tasks in the user's project folder by reading code, editing files and running commands with the tools provided.",
    GUIDELINES,
    `# Permission mode\n${MODE_RULES[permission]}`,
    `# Environment\nFolder: ${env.root}\nPlatform: ${os}, commands run with ${shell} in the folder\nGit repository: ${env.git ? 'yes' : 'no'}\nToday: ${new Date().toDateString()}\nPaths are relative to the folder.`,
    tree && `# Top-level files\n${tree}`,
    env.instructions &&
      `# Project instructions (${env.instructions.file})\n${env.instructions.text.slice(0, MAX_INSTRUCTION_CHARS)}`,
  ]
    .filter(Boolean)
    .join('\n\n')
}

async function environment(rt: RunContext): Promise<Environment> {
  const [git, tree, ...texts] = await Promise.all([
    rt.readFile('.git/HEAD'),
    rt.listDir('.', 1),
    ...INSTRUCTION_FILES.map((f) => rt.readFile(f)),
  ])
  const found = texts.findIndex((t) => t !== null)
  const text = texts[found]
  return {
    root: rt.root,
    git: git !== null,
    tree,
    instructions: text ? { file: INSTRUCTION_FILES[found] ?? '', text } : null,
  }
}

/** Splits calls into batches: runs of read-only calls go in parallel, the rest one by one. */
export function batches(calls: ToolCall[], readOnly: (name: string) => boolean): ToolCall[][] {
  const out: ToolCall[][] = []
  for (const call of calls) {
    const last = out.at(-1)
    const first = last?.[0]
    if (last && first && readOnly(call.name) && readOnly(first.name)) last.push(call)
    else out.push([call])
  }
  return out
}

export async function runAgent(rt: RunContext): Promise<void> {
  const env = await environment(rt)
  let retriedLength = false
  for (;;) {
    const tools = rt.tools.list().filter((t) => t.name !== SUBMIT_PLAN || rt.permission === 'plan')
    const readOnly = new Set(tools.filter((t) => t.effect === 'read').map((t) => t.name))
    const turn = await rt.model.turn({
      system: systemPrompt(env, rt.permission),
      tools: tools.map((t) => t.name),
    })
    if (!turn.toolCalls.length) {
      if (turn.finishReason === 'length' && !retriedLength) {
        retriedLength = true
        continue
      }
      return rt.finish('done')
    }
    retriedLength = false
    for (const batch of batches(turn.toolCalls, (name) => readOnly.has(name))) {
      const outcomes = await Promise.all(batch.map((call) => rt.tools.call(call)))
      const plan = batch.findIndex((call) => call.name === SUBMIT_PLAN)
      if (plan !== -1 && outcomes[plan]?.ok) return rt.finish('plan_ready')
    }
  }
}
