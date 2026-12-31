import type { PatchLine } from './changes'
import { mention } from './references'

type Side = 'additions' | 'deletions'

/** Lines picked in a diff, in the direction they were dragged. */
export interface LineRange {
  start: number
  side?: Side
  end: number
  endSide?: Side
}

export interface ReviewComment {
  id: string
  /** The message whose changes it is on, or empty for all changes. */
  scope: string
  file: string
  /** The line it is shown under. */
  side: Side
  line: number
  /** The lines it is about, in words. */
  place: string
  quote: string[]
  /** Empty until it is saved. */
  text: string
}

const MAX_QUOTED = 20
const SIGNS: Record<PatchLine['change'], string> = { added: '+', removed: '-', same: ' ' }

function describe(rows: PatchLine[]): string {
  const current = rows.flatMap((r) => r.new ?? [])
  const numbers = current.length ? current : rows.flatMap((r) => r.old ?? [])
  const [first, last] = [numbers[0], numbers.at(-1)]
  const place = first === last ? `line ${first}` : `lines ${first}-${last}`
  return current.length ? place : `removed ${place}`
}

/** Where a comment on these lines goes and what it quotes, or null when they are not in the patch. */
export function commentTarget(lines: PatchLine[], range: LineRange) {
  const { start, side = 'additions', end, endSide = side } = range
  const find = (line: number, on: Side) =>
    lines.findIndex((l) => (on === 'additions' ? l.new : l.old) === line)
  const ends = [
    { index: find(start, side), side, line: start },
    { index: find(end, endSide), side: endSide, line: end },
  ].toSorted((a, b) => a.index - b.index)
  const [first, last] = ends
  if (!first || !last || first.index === -1) return null
  const rows = lines.slice(first.index, last.index + 1)
  const quote = rows.slice(0, MAX_QUOTED).map((r) => SIGNS[r.change] + r.text)
  if (rows.length > MAX_QUOTED) quote.push('…')
  return { side: last.side, line: last.line, place: describe(rows), quote }
}

/** Mentions each file, so the agent reads it with the message. */
export const reviewMessage = (comments: ReviewComment[]) =>
  [
    'Address these comments on the changes:',
    ...comments.map((c) =>
      [`${mention(c.file)} ${c.place}`, ...c.quote.map((q) => `> ${q}`), c.text].join('\n'),
    ),
  ].join('\n\n')
