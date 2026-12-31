/**
 * @typedef {import('../sdk').Permission} Permission
 * @typedef {import('../sdk').RunContext} RunContext
 * @typedef {import('../sdk').ToolCall} ToolCall
 * @typedef {import('../sdk').SkillInfo} SkillInfo
 * @typedef {import('../sdk').PluginContext['settings']} Settings
 * @typedef {{
 *   name: string
 *   path: string
 *   git: boolean
 *   instructions: { file: string, text: string } | null
 * }} Folder
 * @typedef {{
 *   folders: Folder[]
 *   tree: string[]
 *   skills: SkillInfo[]
 *   userInstructions: string
 *   temporary: boolean
 *   scratchpad: string
 * }} Environment
 */

const SUBMIT_PLAN = 'submit_plan'
const UPDATE_TODOS = 'update_todos'

const STALE_TASK_TURNS = 4
const MAX_INSTRUCTION_CHARS = 20_000
const MAX_TREE_ENTRIES = 80
const MAX_SKILL_DESCRIPTION = 400
const INSTRUCTION_FILES = ['AGENTS.md', 'CLAUDE.md']

function platform() {
  const ua = navigator.userAgent
  if (ua.includes('Windows')) return { os: 'Windows', shell: 'cmd.exe' }
  return { os: ua.includes('Mac') ? 'macOS' : 'Linux', shell: 'sh' }
}

/** @type {Record<Permission, string>} */
const MODE_RULES = {
  auto: 'File changes and commands run without asking, except risky commands and paths outside the project.',
  manual:
    'The user approves each file change and each command that is not read-only. If they deny one, read their reason, adjust, and do not retry the same call.',
  plan: `You are in plan mode. You can read, search and run read-only commands such as ls, cat, grep and git log, but you cannot change anything. Investigate until you understand the task, then call ${SUBMIT_PLAN} once with a concise, numbered plan in Markdown that names the files to change. Do not attempt edits.`,
}

const GUIDELINES = `# How to work
- Be concise. Do the work instead of describing what you would do.
- Understand before changing: use glob, grep and read_file to find the relevant code and its conventions. Mimic the existing style, libraries and patterns; do not assume a library is available without checking.
- Call independent tools in parallel in one turn, such as several read_file or grep calls.
- Use the dedicated tools instead of shell equivalents: read_file, not cat; grep, not grep or rg in the shell; glob, not find; edit_file, not sed.
- When the user writes @path, they mean that file or folder of the project. It is already loaded when it exists.
- Read a file before editing it. Keep edits minimal and focused on the task. Do not add comments that only restate the code.
- Project instructions below apply to everything in their folder. A subfolder can have its own ${INSTRUCTION_FILES.join(' or ')}: read it before you change files there.
- After changing code, verify it: run the project's tests, type checker or linter if they exist. Fix what you broke.
- Commands must not need input. Never run long-lived servers or watchers; they are stopped when the command ends.
- Never commit, push, or change git history unless the user asks. Never undo changes you did not make.
- Never read or print secrets such as .env files unless the task needs it.
- When done, reply with a short summary: what changed (with file paths), how you verified it, and anything left to do.

# Task list
The user follows your progress on a task list that is always on screen. Keep it with ${UPDATE_TODOS}.
- Create it in your first turn of every request that needs tools, together with your first calls. Only skip it when you can answer without any tool.
- Write two to eight short steps, each one an outcome the user understands, such as "Fix the date parser". Include checking the result.
- Update it the moment a step is done or the plan changes: mark that step done and the next one active, together with the calls that start it. Never mark a step done before it is.
- A new request gets a new list. When you implement an approved plan, use its steps.
- Before your final reply, update it so that it shows what is really done. Leave steps you did not finish as pending and say why.`

const TASK_LIST_REMINDER = `# Reminder
The task list is missing or out of date. Call ${UPDATE_TODOS} in this turn, together with your other calls.`

/** @param {Folder} folder */
const git = (folder) => `Git repository: ${folder.git ? 'yes' : 'no'}`

/** @param {Folder[]} folders */
function folderSection(folders) {
  const [primary] = folders
  if (primary && folders.length === 1) {
    return `Folder: ${primary.path}\n${git(primary)}\nPaths are relative to the folder. Every command starts in it: a cd does not carry over to the next one.`
  }
  const list = folders
    .map((f) => `- ${f.name}${f === primary ? ' (primary)' : ''}: ${f.path}. ${git(f)}`)
    .join('\n')
  return `The project has a primary folder and additional ones:\n${list}\nStart every path with the folder's name, such as ${primary?.name}/README.md. Every command starts in the primary folder, unless you name another one in its folder argument, and uses paths relative to where it starts. A cd does not carry over to the next command. A change can need work in more than one folder.`
}

/** @param {Environment} env */
function temporarySection({ temporary, scratchpad }) {
  const notes = [
    temporary &&
      'The user has not chosen a folder, so this one is temporary and was made for this chat. It is deleted with the chat: give the full path of files the user may want to keep.',
    scratchpad &&
      `Scratchpad: ${scratchpad}\nPut files the user did not ask for there, such as throwaway scripts, test data and long output, not in the project or another temp folder. Use its full path. File tools do not ask for approval there.`,
  ]
  return notes.filter(Boolean).join('\n')
}

/** @param {SkillInfo[]} skills */
function skillSection(skills) {
  if (!skills.length) return ''
  const list = skills
    .filter((s) => s.automatic)
    .map((s) => `- ${s.name}: ${s.description.slice(0, MAX_SKILL_DESCRIPTION)}`)
    .join('\n')
  return `# Skills\nInstructions for specific kinds of tasks. When one fits the task, load it with read_skill before you start, and follow it. When the user writes /name, that skill is already loaded: follow it.\n${list}`
}

/**
 * @param {Environment} env
 * @param {Permission} permission
 * @param {boolean} remind
 */
function systemPrompt(env, permission, remind) {
  const { os, shell } = platform()
  const tree =
    env.tree.slice(0, MAX_TREE_ENTRIES).join('\n') +
    (env.tree.length > MAX_TREE_ENTRIES ? '\n…' : '')
  return [
    "You are an autonomous software engineering agent. You complete tasks in the user's project by reading code, editing files and running commands with the tools provided.",
    GUIDELINES,
    `# Permission mode\n${MODE_RULES[permission]}`,
    `# Environment\nPlatform: ${os}, commands run with ${shell}\nToday: ${new Date().toDateString()}\n${folderSection(env.folders)}\n${temporarySection(env)}`,
    tree && `# Top-level files\n${tree}`,
    skillSection(env.skills),
    env.userInstructions && `# User instructions\n${env.userInstructions}`,
    ...env.folders.map(
      ({ instructions }) =>
        instructions &&
        `# Project instructions (${instructions.file})\n${instructions.text.slice(0, MAX_INSTRUCTION_CHARS)}`,
    ),
    remind && TASK_LIST_REMINDER,
  ]
    .filter(Boolean)
    .join('\n\n')
}

/**
 * @param {RunContext} run
 * @param {import('../sdk').WorkspaceFolder} folder
 * @returns {Promise<Folder>}
 */
async function describeFolder(run, folder) {
  const prefix = run.folders.length > 1 ? `${folder.name}/` : ''
  const files = INSTRUCTION_FILES.map((name) => prefix + name)
  const [head, ...texts] = await Promise.all(
    [`${prefix}.git/HEAD`, ...files].map((file) => run.readFile(file)),
  )
  const found = texts.findIndex((text) => text?.trim())
  const text = texts[found]
  return {
    ...folder,
    git: head !== null,
    instructions: text ? { file: files[found] ?? '', text } : null,
  }
}

/**
 * @param {RunContext} run
 * @param {Settings} settings
 * @returns {Promise<Environment>}
 */
async function environment(run, settings) {
  const [folders, tree, skills, instructions] = await Promise.all([
    Promise.all(run.folders.map((folder) => describeFolder(run, folder))),
    run.listDir('.', 1),
    run.skills(),
    settings.get('instructions'),
  ])
  const { temporary, scratchpad } = run
  const userInstructions = String(instructions ?? '').trim()
  return { folders, tree, skills, userInstructions, temporary, scratchpad }
}

/**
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

/**
 * @param {RunContext} run
 * @param {Settings} settings
 */
async function runAgent(run, settings) {
  const env = await environment(run, settings)
  let retriedLength = false
  let staleTurns = STALE_TASK_TURNS - 1
  for (;;) {
    const [permission, available] = await Promise.all([run.permission(), run.tools.list()])
    const tools = available.filter((t) => t.name !== SUBMIT_PLAN || permission === 'plan')
    const readOnly = new Set(tools.filter((t) => t.effect === 'read').map((t) => t.name))
    const turn = await run.model.turn({
      system: systemPrompt(env, permission, staleTurns >= STALE_TASK_TURNS),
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
    staleTurns = turn.toolCalls.some((call) => call.name === UPDATE_TODOS) ? 0 : staleTurns + 1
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
    context.modes.register({ id: 'agent', run: (run) => runAgent(run, context.settings) })
    context.commands.register({
      id: 'new-chat',
      label: 'New agent chat',
      run: (command) => command.newChat('agent'),
    })
    context.tools.register({
      name: UPDATE_TODOS,
      description:
        'Replace the task list shown to the user. Always send every task. Keep exactly one active until all are done.',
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
        return 'Task list updated'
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
