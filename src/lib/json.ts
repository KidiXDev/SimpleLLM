import { errorText } from './notify'

export interface JsonProblem {
  message: string
  /** Counted from zero. */
  line: number
  character: number
}

const SPACE = /[ \t\r\n]*/y
const STRING = /"(?:[^"\\\p{Cc}]|\\(?:["\\/bfnrt]|u[\da-f]{4}))*"/iuy
const SCALAR = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null/y

/** Reads JSON up to its first mistake. Browsers report the position in different ways or not at all. */
function firstMistake(text: string) {
  let at = 0
  let expected: string | null = null

  function take(pattern: RegExp | string): boolean {
    SPACE.lastIndex = at
    SPACE.exec(text)
    at = SPACE.lastIndex
    if (typeof pattern === 'string') {
      if (!text.startsWith(pattern, at)) return false
      at += pattern.length
      return true
    }
    pattern.lastIndex = at
    if (!pattern.test(text)) return false
    at = pattern.lastIndex
    return true
  }

  function need(pattern: RegExp | string, name: string): boolean {
    if (take(pattern)) return true
    expected ??= name
    return false
  }

  function list(end: string, item: () => boolean): boolean {
    if (take(end)) return true
    do if (!item()) return false
    while (take(','))
    return need(end, `, or ${end}`)
  }

  const entry = () => need(STRING, 'a name in double quotes') && need(':', ':') && value()

  function value(): boolean {
    if (take('{')) return list('}', entry)
    if (take('[')) return list(']', value)
    return take(STRING) || need(SCALAR, 'a value')
  }

  if (value()) {
    take('')
    if (at < text.length) expected = 'the end'
  }
  return { at, expected }
}

export function jsonProblem(text: string): JsonProblem | null {
  try {
    JSON.parse(text)
    return null
  } catch (e) {
    const { at, expected } = firstMistake(text)
    const before = text.slice(0, at).split('\n')
    const line = before.length - 1
    return {
      message: expected ? `Line ${line + 1}: expected ${expected}` : errorText(e),
      line,
      character: before.at(-1)?.length ?? 0,
    }
  }
}
