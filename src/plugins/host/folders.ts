import type { WorkspaceFolder } from '@plugins/sdk'

import { isOutside } from './shell'

const clean = (path: string) =>
  path
    .replace(/\\/g, '/')
    .replace(/\/+/g, '/')
    .replace(/^(\.\/)+/, '')
    .replace(/\/$/, '') || '.'

/** The part of `path` below `base`, or null when it does not start with it. */
function below(base: string, path: string): string | null {
  const [prefix, given] = [clean(base), clean(path)]
  if (given === prefix) return '.'
  return given.startsWith(`${prefix}/`) ? given.slice(prefix.length + 1) : null
}

export const folderName = (path: string) => clean(path).split('/').at(-1) || path

/** Folders with a unique name each, so that a path can start with the name of its folder. */
function named(paths: readonly string[]): WorkspaceFolder[] {
  const folders: WorkspaceFolder[] = []
  for (const path of paths) {
    const base = folderName(path)
    let name = base
    for (let n = 2; folders.some((f) => f.name === name); n++) name = `${base}-${n}`
    folders.push({ name, path })
  }
  return folders
}

/**
 * The folders of a run, the primary one first. With one folder, paths are relative to it. With
 * several, they start with a folder's name, such as `api/src/main.ts`, or are in the primary one.
 * The scratchpad is not one of the folders: only its absolute path leads there.
 */
export function createWorkspace(paths: readonly string[], scratchpadPath?: string) {
  const folders = named(paths)
  const scratchpad: WorkspaceFolder | null = scratchpadPath
    ? { name: clean(scratchpadPath), path: scratchpadPath }
    : null
  const [primary] = folders

  function show(folder: WorkspaceFolder, path: string): string {
    if (folders.length === 1 && folder !== scratchpad) return path
    return path === '.' ? folder.name : `${folder.name}/${path}`
  }

  function locate(path: string): { folder: WorkspaceFolder; path: string } {
    const scratch = scratchpad && below(scratchpad.path, path)
    if (scratchpad && scratch) return { folder: scratchpad, path: scratch }
    if (!primary) throw new Error('No folder selected')
    if (folders.length === 1) {
      return { folder: primary, path: below(primary.path, path) ?? clean(path) }
    }
    for (const folder of folders) {
      const rest = below(folder.path, path) ?? below(folder.name, path)
      if (rest !== null) return { folder, path: rest }
    }
    const rest = clean(path)
    if (!isOutside(rest, primary.path)) return { folder: primary, path: rest }
    const names = folders.map((f) => `${f.name}/`).join(', ')
    throw new Error(`Start the path with a folder: ${names}`)
  }

  /** The folders a glob applies to, with the pattern to use in each. */
  function match(pattern: string): { folder: WorkspaceFolder; pattern: string }[] {
    const byPrefix = [...(scratchpad ? [scratchpad] : []), ...(folders.length > 1 ? folders : [])]
    for (const folder of byPrefix) {
      const rest = below(folder.name, pattern)
      if (rest !== null) return [{ folder, pattern: rest === '.' ? '**' : rest }]
    }
    return folders.map((folder) => ({ folder, pattern }))
  }

  function byName(name: string): WorkspaceFolder {
    const folder = name ? folders.find((f) => f.name === name) : primary
    if (!folder) throw new Error(`Unknown folder: ${name}`)
    return folder
  }

  return { folders, scratchpad, root: primary?.path ?? '', show, locate, match, byName }
}

export type Workspace = ReturnType<typeof createWorkspace>

/** The folders with `path` as the primary one, which commands start in. */
export const withPrimary = (folders: readonly string[], path: string) => [
  path,
  ...folders.filter((f) => f !== path),
]

/** Adds a folder to a project's list, unless one of them already contains it or lies inside it. */
export function withFolder(folders: readonly string[], path: string): string[] {
  const overlap = folders.find((f) => !isOutside(path, f) || !isOutside(f, path))
  if (overlap) throw new Error(`${path} overlaps ${overlap}`)
  return [...folders, path]
}
