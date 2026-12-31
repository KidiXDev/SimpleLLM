import { CREATE_FILE, WEB_SEARCH } from './tools'
import type { ToolItem, Variant } from './types'

export interface Work {
  /** Changes when something new starts, so that its time starts at zero. */
  id: string
  label: string
  since?: number | undefined
  waiting?: boolean
}

const LABELS: Record<string, string> = {
  list_dir: 'Looking through files',
  glob: 'Looking through files',
  grep: 'Looking through files',
  read_file: 'Reading',
  read_skill: 'Reading',
  write_file: 'Editing',
  edit_file: 'Editing',
  run_command: 'Running command',
  web_fetch: 'Reading a page',
  update_todos: 'Updating tasks',
  submit_plan: 'Writing the plan',
  [WEB_SEARCH]: 'Searching the web',
  [CREATE_FILE]: 'Creating a file',
}

const THINKING: Work = { id: 'thinking', label: 'Thinking' }
const WRITING: Work = { id: 'writing', label: 'Writing' }

const toolWork = ({ id, name }: { id: string; name: string }): Work => ({
  id,
  label: LABELS[name] ?? `Using ${name}`,
})

/** What a reply is doing right now. */
export function currentWork({ content, tools = [], run }: Variant): Work {
  if (run) {
    const byStatus = (status: ToolItem['status']) =>
      run.items.findLast((i): i is ToolItem => i.type === 'tool' && i.status === status)
    const asking = byStatus('awaiting')
    if (asking) return { id: `ask-${asking.id}`, label: 'Waiting for you', waiting: true }
    const running = byStatus('running')
    if (running) return { ...toolWork(running), since: running.startedAt }
    return run.items.at(-1)?.type === 'text' ? WRITING : THINKING
  }
  const running = tools.findLast((t) => t.result === undefined)
  if (running) return toolWork(running)
  return content.length > (tools.at(-1)?.at ?? 0) ? WRITING : THINKING
}
