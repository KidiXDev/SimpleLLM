/**
 * @typedef {import('../sdk').Permission} Permission
 * @typedef {import('../sdk').RunContext} RunContext
 * @typedef {import('../sdk').ToolCall} ToolCall
 * @typedef {{
 *   root: string
 *   git: boolean
 *   tree: string[]
 *   instructions: { file: string, text: string } | null
 * }} Environment
 */

const SUBMIT_PLAN = 'submit_plan'
const UPDATE_TODOS = 'update_todos'

const MAX_INSTRUCTION_CHARS = 20_000
const MAX_TREE_ENTRIES = 80
const INSTRUCTION_FILES = ['AGENTS.md', 'CLAUDE.md']

function platform() {
  const ua = navigator.userAgent
  if (ua.includes('Windows')) return { os: 'Windows', shell: 'cmd.exe' }
  return { os: ua.includes('Mac') ? 'macOS' : 'Linux', shell: 'sh' }
}

/** @type {Record<Permission, string>} */
const MODE_RULES = {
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

/**
 * @param {Environment} env
 * @param {Permission} permission
 */
function systemPrompt(env, permission) {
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

/**
 * @param {RunContext} run
 * @returns {Promise<Environment>}
 */
async function environment(run) {
  const [git, tree, ...texts] = await Promise.all([
    run.readFile('.git/HEAD'),
    run.listDir('.', 1),
    ...INSTRUCTION_FILES.map((f) => run.readFile(f)),
  ])
  const found = texts.findIndex((t) => t !== null)
  const text = texts[found]
  return {
    root: run.root,
    git: git !== null,
    tree,
    instructions: text ? { file: INSTRUCTION_FILES[found] ?? '', text } : null,
  }
}

/**
 * Splits calls into batches: runs of read-only calls go in parallel, the rest one by one.
 * @param {ToolCall[]} calls
 * @param {(name: string) => boolean} readOnly
 */
function batches(calls, readOnly) {
  /** @type {ToolCall[][]} */
  const out = []
  for (const call of calls) {
    const last = out.at(-1)
    const first = last?.[0]
    if (last && first && readOnly(call.name) && readOnly(first.name)) last.push(call)
    else out.push([call])
  }
  return out
}

/** @param {RunContext} run */
async function runAgent(run) {
  const env = await environment(run)
  let retriedLength = false
  for (;;) {
    const [permission, available] = await Promise.all([run.permission(), run.tools.list()])
    const tools = available.filter((t) => t.name !== SUBMIT_PLAN || permission === 'plan')
    const readOnly = new Set(tools.filter((t) => t.effect === 'read').map((t) => t.name))
    const turn = await run.model.turn({
      system: systemPrompt(env, permission),
      tools: tools.map((t) => t.name),
    })
    if (!turn.toolCalls.length) {
      if (turn.finishReason === 'length' && !retriedLength) {
        retriedLength = true
        continue
      }
      return run.finish('done')
    }
    retriedLength = false
    for (const batch of batches(turn.toolCalls, (name) => readOnly.has(name))) {
      const outcomes = await Promise.all(batch.map((call) => run.tools.call(call)))
      const plan = batch.findIndex((call) => call.name === SUBMIT_PLAN)
      if (plan !== -1 && outcomes[plan]?.ok) return run.finish('plan_ready')
    }
  }
}

/** @type {import('../sdk').Plugin} */
const plugin = {
  activate(context) {
    context.modes.register({ id: 'agent', run: runAgent })
    context.commands.register({
      id: 'new-chat',
      label: 'New agent chat',
      run: (command) => command.newChat('agent'),
    })
    context.tools.register({
      name: UPDATE_TODOS,
      description: 'Replace the todo list shown to the user. Keep exactly one item active.',
      effect: 'none',
      parameters: {
        type: 'object',
        properties: {
          todos: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                text: { type: 'string' },
                status: { type: 'string', enum: ['pending', 'active', 'done'] },
              },
              required: ['text', 'status'],
            },
          },
        },
        required: ['todos'],
      },
      async run(args, tool) {
        await tool.todos(/** @type {import('../sdk').Todo[]} */ (args['todos']))
        return 'Todo list updated'
      },
    })
    context.tools.register({
      name: SUBMIT_PLAN,
      description: 'Submit your plan for the user to review. Only available in plan mode.',
      effect: 'none',
      parameters: {
        type: 'object',
        properties: { plan: { type: 'string', description: 'The plan in Markdown' } },
        required: ['plan'],
      },
      run(args, tool) {
        tool.plan(String(args['plan']))
        return 'Plan submitted. Wait for the user to approve it.'
      },
    })
  },
}

module.exports = plugin
