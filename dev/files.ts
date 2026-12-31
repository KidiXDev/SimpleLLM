import { DEMO_FILES, DEMO_FOLDER } from './scenarios'

type Tree = Map<string, string>

let files: Tree = new Map(
  Object.entries(DEMO_FILES).map(([path, content]) => [`${DEMO_FOLDER}/${path}`, content]),
)
const snapshots = new Map<string, Tree>()

const inside = (root: string, tree = files) =>
  [...tree].flatMap(([path, content]) =>
    path.startsWith(`${root}/`) ? [{ path: path.slice(root.length + 1), content }] : [],
  )

const linesOf = (text = '') => (text ? text.replace(/\n$/, '').split('\n') : [])

function hunk(before: string[], after: string[]) {
  let start = 0
  while (start < before.length && before[start] === after[start]) start++
  let end = 0
  while (
    end < Math.min(before.length, after.length) - start &&
    before.at(-1 - end) === after.at(-1 - end)
  ) {
    end++
  }
  return {
    lead: before.slice(0, start),
    removed: before.slice(start, before.length - end),
    added: after.slice(start, after.length - end),
    trail: before.slice(before.length - end),
  }
}

interface Range {
  root: string
  trees?: { from: string; to?: string }
}

function changes({ root, trees }: Range) {
  const before = new Map(
    inside(root, snapshots.get(trees?.from ?? '') ?? files).map((f) => [f.path, f.content]),
  )
  const after = new Map(
    inside(root, snapshots.get(trees?.to ?? '') ?? files).map((f) => [f.path, f.content]),
  )
  return [...new Set([...before.keys(), ...after.keys()])]
    .filter((path) => before.get(path) !== after.get(path))
    .map((path) => ({ path, ...hunk(linesOf(before.get(path)), linesOf(after.get(path))) }))
}

export const changedFiles = (range: Range) =>
  changes(range).map(({ path, added, removed }) => ({
    path,
    added: added.length,
    removed: removed.length,
  }))

const span = (count: number) => `${count ? 1 : 0},${count}`

export function patch(range: Range & { path: string }): string {
  const change = changes(range).find((c) => c.path === range.path)
  if (!change) return ''
  const { path, lead, removed, added, trail } = change
  const kept = lead.length + trail.length
  return [
    `diff --git a/${path} b/${path}`,
    `--- a/${path}`,
    `+++ b/${path}`,
    `@@ -${span(kept + removed.length)} +${span(kept + added.length)} @@`,
    ...lead.map((l) => ` ${l}`),
    ...removed.map((l) => `-${l}`),
    ...added.map((l) => `+${l}`),
    ...trail.map((l) => ` ${l}`),
    '',
  ].join('\n')
}

export function snapshot(): string {
  const id = `tree-${snapshots.size}`
  snapshots.set(id, new Map(files))
  return id
}

export function restore(id: string) {
  files = new Map(snapshots.get(id))
}

export function read(root: string, path: string) {
  const content = files.get(`${root}/${path}`)
  if (content === undefined) throw new Error(`No such file: ${path}`)
  return { path, content, mtime: 1 }
}

export function write(root: string, path: string, content: string) {
  files.set(`${root}/${path}`, content)
  return { path, mtime: 1 }
}

export function list(root: string, path: string, depth: number) {
  const folder = path === '.' ? root : `${root}/${path}`
  const entries = inside(folder).map((f) => {
    const parts = f.path.split('/')
    return parts.length > depth ? `${parts.slice(0, depth).join('/')}/` : f.path
  })
  return { entries: [...new Set(entries)].toSorted(), truncated: false }
}

export const find = (root: string, query: string) =>
  inside(root)
    .map((f) => f.path)
    .filter((path) => path.includes(query))

export const glob = (root: string, pattern: string) => ({
  entries: find(root, pattern.split('*').at(-1) ?? ''),
  truncated: false,
})

export const grep = (root: string, pattern: string) => ({
  matches: inside(root).flatMap(({ path, content }) =>
    linesOf(content).flatMap((text, i) =>
      new RegExp(pattern).test(text) ? [{ path, line: i + 1, text }] : [],
    ),
  ),
  truncated: false,
})
