import {
  BookOpenIcon,
  ClipboardListIcon,
  FilePenIcon,
  FilePlusIcon,
  FileTextIcon,
  FolderTreeIcon,
  GlobeIcon,
  LinkIcon,
  ListTodoIcon,
  SearchIcon,
  TerminalIcon,
  TextSearchIcon,
  WrenchIcon,
} from '@lucide/vue'
import type { Component } from 'vue'

import type { AgentRun, ToolItem } from '@/lib/types'

/** Whether a run did more than answer, so it has a header above its answer. */
export function hasActivity(run: AgentRun): boolean {
  const [first, ...rest] = run.items.filter((i) => i.type === 'tool' || i.text.trim())
  return !!run.todos?.length || !!rest.length || (!!first && first.type !== 'text')
}

export function parseArgs(raw: string): Record<string, unknown> {
  try {
    const value = JSON.parse(raw) as unknown
    return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

const text = (v: unknown, fallback = '') => (typeof v === 'string' ? v : fallback)

const TOOLS: Record<string, { icon: Component; title: (a: Record<string, unknown>) => string }> = {
  list_dir: { icon: FolderTreeIcon, title: (a) => `List ${text(a['path'], '.')}` },
  read_file: { icon: FileTextIcon, title: (a) => `Read ${text(a['path'], '')}` },
  glob: { icon: SearchIcon, title: (a) => `Find ${text(a['pattern'], '')}` },
  grep: { icon: TextSearchIcon, title: (a) => `Search “${text(a['pattern'], '')}”` },
  write_file: { icon: FilePlusIcon, title: (a) => `Write ${text(a['path'], '')}` },
  edit_file: { icon: FilePenIcon, title: (a) => `Edit ${text(a['path'], '')}` },
  run_command: {
    icon: TerminalIcon,
    title: (a) =>
      [text(a['folder']), text(a['command'], 'Run command')].filter(Boolean).join(' > '),
  },
  read_skill: { icon: BookOpenIcon, title: (a) => `Skill ${text(a['name'])}` },
  web_search: { icon: GlobeIcon, title: (a) => `Search web “${text(a['query'], '')}”` },
  web_fetch: { icon: LinkIcon, title: (a) => `Fetch ${text(a['url'], '')}` },
  update_todos: { icon: ListTodoIcon, title: () => 'Update todos' },
  submit_plan: { icon: ClipboardListIcon, title: () => 'Submit plan' },
}

export function toolInfo(item: ToolItem): { icon: Component; title: string } {
  const tool = TOOLS[item.name]
  return tool
    ? { icon: tool.icon, title: tool.title(parseArgs(item.args)) }
    : { icon: WrenchIcon, title: item.name }
}

export interface DiffLine {
  change: 'same' | 'removed' | 'added'
  text: string
}

/** What a file tool changes: lines around the edit that stay the same are not marked. */
export function fileDiff(item: ToolItem): DiffLine[] | null {
  const args = parseArgs(item.args)
  const lines = (key: string) => text(args[key]).split('\n')
  const mark = (change: DiffLine['change'], list: string[]) =>
    list.map((line) => ({ change, text: line }))
  if (item.name === 'write_file') return mark('added', lines('content'))
  if (item.name !== 'edit_file') return null
  const [before, after] = [lines('old_string'), lines('new_string')]
  const shortest = Math.min(before.length, after.length)
  let start = 0
  while (start < shortest && before[start] === after[start]) start++
  let end = 0
  while (end < shortest - start && before.at(-1 - end) === after.at(-1 - end)) end++
  return [
    ...mark('same', before.slice(0, start)),
    ...mark('removed', before.slice(start, before.length - end)),
    ...mark('added', after.slice(start, after.length - end)),
    ...mark('same', before.slice(before.length - end)),
  ]
}
