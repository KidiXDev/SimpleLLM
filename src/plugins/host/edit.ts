export interface Replaced {
  content: string
  count: number
  fuzzy: boolean
}

const squash = (line: string) => line.replace(/\s+/g, ' ').trim()
const indentOf = (line: string) => /^[ \t]*/.exec(line)?.[0] ?? ''

/** Re-indents `text` when the model's old_string was indented differently from the file. */
function reindent(text: string, from: string, to: string): string {
  if (from === to) return text
  return text
    .split('\n')
    .map((line) => (line.startsWith(from) ? to + line.slice(from.length) : line))
    .join('\n')
}

/**
 * Replaces `oldString` in `content`. Tries an exact match first, then a line-by-line match
 * that ignores whitespace differences, which models get wrong most often.
 */
export function replaceText(
  content: string,
  oldString: string,
  newString: string,
  replaceAll = false,
): Replaced {
  if (!oldString) throw new Error('old_string is empty')
  if (oldString === newString) throw new Error('old_string and new_string are the same')
  const eol = content.includes('\r\n') ? '\r\n' : '\n'
  const withEol = (s: string) => (eol === '\r\n' ? s.replace(/\r?\n/g, '\r\n') : s)

  const exact = content.split(oldString).length - 1
  if (exact === 1 || (exact > 1 && replaceAll)) {
    const next = withEol(newString)
    return { content: content.split(oldString).join(next), count: exact, fuzzy: false }
  }
  if (exact > 1) {
    throw new Error(`old_string matches ${exact} places. Add more context or set replace_all.`)
  }

  const lines = content.split('\n')
  const wanted = oldString.replace(/\r/g, '').replace(/\n$/, '').split('\n')
  const target = wanted.map(squash)
  const starts: number[] = []
  for (let i = 0; i + wanted.length <= lines.length; i++) {
    if (target.every((t, j) => squash(lines[i + j] ?? '') === t)) starts.push(i)
  }
  if (!starts.length) throw new Error('old_string was not found. Read the file again.')
  if (starts.length > 1 && !replaceAll) {
    throw new Error(
      `old_string matches ${starts.length} places. Add more context or set replace_all.`,
    )
  }
  const firstWanted = wanted.findIndex((l) => l.trim())
  const fromIndent = indentOf(wanted[firstWanted] ?? '')
  for (const start of starts.toReversed()) {
    const toIndent = indentOf(lines[start + Math.max(firstWanted, 0)] ?? '')
    const replacement = reindent(newString.replace(/\r/g, ''), fromIndent, toIndent).split('\n')
    const carriage = lines[start + wanted.length - 1]?.endsWith('\r') ? '\r' : ''
    lines.splice(start, wanted.length, ...replacement.map((l) => l + carriage))
  }
  return { content: lines.join('\n'), count: starts.length, fuzzy: true }
}

export function isSensitive(path: string): boolean {
  const name = path.split(/[\\/]/).pop() ?? ''
  if (/^\.env(\..+)?$/.test(name)) return !/\.(example|sample|template)$/.test(name)
  return (
    /^(id_(rsa|dsa|ecdsa|ed25519)|\.netrc|\.npmrc|\.pypirc)$/.test(name) ||
    /\.(pem|key|p12|pfx)$/.test(name)
  )
}
