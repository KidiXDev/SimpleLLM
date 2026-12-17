import type { CharacterBook, LoreEntry } from './card'

const DEFAULT_SCAN_DEPTH = 4
const DEFAULT_TOKEN_BUDGET = 2048
const CHARS_PER_TOKEN = 4

function matches(entry: LoreEntry, keys: string[] | undefined, text: string): boolean {
  if (!keys?.length) return false
  const haystack = entry.case_sensitive ? text : text.toLowerCase()
  return keys.some((k) => k && haystack.includes(entry.case_sensitive ? k : k.toLowerCase()))
}

/** Lorebook entries triggered by the most recent messages, in insertion order, within the budget. */
export function activeEntries(book: CharacterBook | undefined, recent: string[]): string[] {
  if (!book) return []
  const depth = book.scan_depth ?? DEFAULT_SCAN_DEPTH
  const text = recent.slice(Math.max(0, recent.length - depth)).join('\n')
  const hits = book.entries
    .filter(
      (e) =>
        e.enabled &&
        e.content &&
        (e.constant ||
          (matches(e, e.keys, text) &&
            (!e.selective || !e.secondary_keys?.length || matches(e, e.secondary_keys, text)))),
    )
    .toSorted((a, b) => a.insertion_order - b.insertion_order)
  let budget = (book.token_budget ?? DEFAULT_TOKEN_BUDGET) * CHARS_PER_TOKEN
  const out: string[] = []
  for (const e of hits) {
    if (e.content.length > budget) continue
    budget -= e.content.length
    out.push(e.content)
  }
  return out
}
