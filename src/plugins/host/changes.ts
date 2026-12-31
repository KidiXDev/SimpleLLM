import { invoke } from '@tauri-apps/api/core'

import type { AgentRun, LineCounts, Message } from '@/lib/types'

import { createWorkspace } from './folders'

export interface FileChange extends LineCounts {
  path: string
}

/** A folder and the checkpoints to compare. Without them, its repository since the last commit. */
interface DiffSource {
  root: string
  /** Without `to`, the folder as it is now. */
  trees?: { id: string; from: string; to?: string }
}

export interface ChangedFile extends FileChange {
  /** The path as the chat shows it, which starts with a folder when there are several. */
  name: string
  source: DiffSource
}

export interface DiffLine {
  change: 'same' | 'removed' | 'added'
  text: string
}

/** A line of a patch with its numbers in the old and the new file. */
export interface PatchLine extends DiffLine {
  old?: number
  new?: number
}

const checkpointsOf = (messages: Message[]) =>
  messages.flatMap((m) => m.variants).flatMap((v) => v.run?.checkpoints ?? [])

/** Where a chat without chosen folders has worked. */
export const checkpointRoots = (messages: Message[]) => [
  ...new Set(checkpointsOf(messages).map((c) => c.root)),
]

/** A folder since the chat first worked in it. */
function sinceFirstRun(root: string, messages: Message[]): DiffSource | undefined {
  const checkpoints = checkpointsOf(messages).filter((c) => c.root === root)
  const id = checkpoints.at(-1)?.id
  const first = checkpoints.find((c) => c.id === id)
  return first && { root, trees: { id: first.id, from: first.tree } }
}

/** What one run changed. Runs saved before checkpoints were taken after a run have none. */
export const runSources = (run: AgentRun | undefined): DiffSource[] =>
  (run?.checkpoints ?? []).flatMap(({ id, root, tree, after }) =>
    after ? [{ root, trees: { id, from: tree, to: after } }] : [],
  )

export async function listChanges(sources: DiffSource[]): Promise<ChangedFile[]> {
  const workspace = createWorkspace(sources.map((s) => s.root))
  const lists = await Promise.all(
    sources.map(async (source) => {
      const files = await invoke<FileChange[]>('diff_files', { ...source })
      const folder = workspace.folders.find((f) => f.path === source.root)
      return files.map((f) => ({
        ...f,
        source,
        name: folder ? workspace.show(folder, f.path) : f.path,
      }))
    }),
  )
  return lists.flat()
}

export interface RepoBranch {
  root: string
  branch: string
}

/** The branches of the folders, and what changed in them: since the last commit in a repository,
 *  since the chat's first run in any other folder. */
export async function folderStatus(roots: string[], messages: Message[]) {
  const found = await Promise.all(
    roots.map(async (root) => ({
      root,
      branch: await invoke<string | null>('git_branch', { root }),
    })),
  )
  const sources = found.flatMap(({ root, branch }) => {
    const source = branch === null ? sinceFirstRun(root, messages) : { root }
    return source ? [source] : []
  })
  return {
    branches: found.filter((f): f is RepoBranch => f.branch !== null),
    files: await listChanges(sources),
  }
}

const MARKS: Record<string, PatchLine['change']> = {
  '+': 'added',
  '-': 'removed',
  ' ': 'same',
}
const HUNK = /^@@ -(\d+)(?:,\d+)? \+(\d+)/

/** The lines of a patch of one file, without its headers. */
export function parsePatch(patch: string): PatchLine[] {
  const lines: PatchLine[] = []
  let next: { old: number; new: number } | undefined
  for (const line of patch.split('\n')) {
    const hunk = HUNK.exec(line)
    if (hunk) next = { old: Number(hunk[1]), new: Number(hunk[2]) }
    const change = MARKS[line.charAt(0)]
    if (hunk || !next || !change) continue
    lines.push({
      change,
      text: line.slice(1),
      ...(change !== 'added' && { old: next.old++ }),
      ...(change !== 'removed' && { new: next.new++ }),
    })
  }
  return lines
}

export const loadPatch = async ({ source, path }: ChangedFile) =>
  (await invoke<string>('diff_patch', { ...source, path })).replaceAll('\r\n', '\n')

export const sumCounts = (list: LineCounts[]) => ({
  added: list.reduce((n, c) => n + (c.added ?? 0), 0),
  removed: list.reduce((n, c) => n + (c.removed ?? 0), 0),
})
