import {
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

import type { ToolItem } from '@/lib/types'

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
  run_command: { icon: TerminalIcon, title: (a) => text(a['command'], 'Run command') },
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
