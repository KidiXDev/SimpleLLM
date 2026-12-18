// A small POSIX-ish shell splitter for permission checks. It is deliberately conservative:
// anything it cannot classify is treated as a normal command that needs approval.

export interface Segment {
  words: string[]
  /** Fed by a pipe from the previous segment. */
  piped: boolean
  /** Writes through a redirect, such as `> file`. */
  writes: boolean
  /** Contains $(...), backticks or <(...), so the real command is unknown. */
  substitution: boolean
  redirectTargets: string[]
}

const newSegment = (piped: boolean): Segment => ({
  words: [],
  piped,
  writes: false,
  substitution: false,
  redirectTargets: [],
})

const HARMLESS_TARGETS = new Set(['/dev/null', '/dev/stdout', '/dev/stderr'])

export function splitCommand(command: string): Segment[] {
  const segments: Segment[] = []
  let seg = newSegment(false)
  let word = ''
  let inWord = false
  let quote: '"' | "'" | null = null
  let redirect: 'out' | 'in' | null = null

  const endWord = () => {
    if (!inWord) return
    if (redirect) {
      seg.redirectTargets.push(word)
      if (redirect === 'out' && !HARMLESS_TARGETS.has(word)) seg.writes = true
      redirect = null
    } else seg.words.push(word)
    word = ''
    inWord = false
  }
  const endSegment = (nextPiped: boolean) => {
    endWord()
    if (seg.words.length || seg.redirectTargets.length) segments.push(seg)
    seg = newSegment(nextPiped)
  }

  for (let i = 0; i < command.length; i++) {
    const ch = command[i] ?? ''
    const next = command[i + 1] ?? ''
    if (quote === "'") {
      if (ch === "'") quote = null
      else word += ch
      continue
    }
    if (ch === '\\') {
      word += next
      inWord = true
      i++
      continue
    }
    if (
      ch === '`' ||
      (ch === '$' && next === '(') ||
      ((ch === '<' || ch === '>') && next === '(')
    ) {
      seg.substitution = true
    }
    if (quote === '"') {
      if (ch === '"') quote = null
      else word += ch
      continue
    }
    if (ch === "'" || ch === '"') {
      quote = ch
      inWord = true
      continue
    }
    if (ch === ' ' || ch === '\t') {
      endWord()
      continue
    }
    if (ch === ';' || ch === '\n') {
      endSegment(false)
      continue
    }
    if (ch === '|') {
      if (next === '|') i++
      endSegment(next !== '|')
      continue
    }
    if (ch === '&') {
      if (next === '&') i++
      else if (next === '>') {
        endWord()
        redirect = 'out'
        i++
        if (command[i + 1] === '>') i++
        continue
      }
      endSegment(false)
      continue
    }
    if (ch === '>' || ch === '<') {
      // A leading file descriptor such as the 2 in 2>&1 belongs to the redirect.
      if (/^\d+$/.test(word)) {
        word = ''
        inWord = false
      }
      endWord()
      if (next === '&') {
        i++
        while (/\d|-/.test(command[i + 1] ?? '')) i++
        continue
      }
      if (ch === '>' && next === '>') i++
      redirect = ch === '>' ? 'out' : 'in'
      continue
    }
    word += ch
    inWord = true
  }
  endSegment(false)
  return segments
}

/** The words after leading VAR=value assignments. */
const commandWords = (seg: Segment) => {
  const start = seg.words.findIndex((w) => !/^[A-Za-z_][A-Za-z0-9_]*=/.test(w))
  return start === -1 ? [] : seg.words.slice(start)
}

const SAFE = new Set([
  'basename',
  'cat',
  'cd',
  'cut',
  'date',
  'diff',
  'dirname',
  'du',
  'echo',
  'false',
  'file',
  'find',
  'git',
  'grep',
  'head',
  'ls',
  'nl',
  'printf',
  'pwd',
  'realpath',
  'rg',
  'sort',
  'stat',
  'tail',
  'tree',
  'true',
  'type',
  'uname',
  'uniq',
  'wc',
  'which',
  'whoami',
])

const SAFE_GIT = new Set([
  'blame',
  'describe',
  'diff',
  'grep',
  'log',
  'ls-files',
  'rev-parse',
  'shortlog',
  'show',
  'status',
])

const UNSAFE_FLAGS: Record<string, RegExp> = {
  find: /^-(exec|execdir|ok|okdir|delete|fprint|fprintf|fls)/,
  sort: /^(-o|--output)/,
  rg: /^--pre/,
}

function gitSubcommand(words: string[]): string | undefined {
  const sub = words.slice(1).find((w) => w !== '--no-pager')
  return sub?.startsWith('-') ? undefined : sub
}

function isSafe(seg: Segment): boolean {
  if (seg.writes || seg.substitution) return false
  const [cmd, ...args] = commandWords(seg)
  if (!cmd || !SAFE.has(cmd)) return false
  if (cmd === 'git') return SAFE_GIT.has(gitSubcommand(commandWords(seg)) ?? '')
  const unsafe = UNSAFE_FLAGS[cmd]
  return !unsafe || !args.some((a) => unsafe.test(a))
}

const ALWAYS_RISKY = new Set([
  'chown',
  'dd',
  'doas',
  'eval',
  'halt',
  'mkfs',
  'poweroff',
  'reboot',
  'shutdown',
  'su',
  'sudo',
])
const INTERPRETERS = new Set([
  'sh',
  'bash',
  'zsh',
  'fish',
  'python',
  'python3',
  'node',
  'perl',
  'ruby',
])
const BROAD_TARGETS = new Set(['/', '~', '.', '..', '*', './*', '~/'])

function isRisky(seg: Segment): boolean {
  const words = commandWords(seg)
  const [cmd = '', ...args] = words
  if (ALWAYS_RISKY.has(cmd) || cmd.startsWith('mkfs')) return true
  if (seg.piped && INTERPRETERS.has(cmd)) return true
  if (cmd === 'rm' && args.some((a) => /^-[a-zA-Z]*[rR]/.test(a) || a === '--recursive')) {
    return args.some((a) => BROAD_TARGETS.has(a))
  }
  if (cmd !== 'git') return false
  const sub = gitSubcommand(words)
  if (sub === 'push' || sub === 'clean') return true
  if (sub === 'reset') return args.includes('--hard')
  if (sub === 'checkout' || sub === 'restore') return args.includes('.')
  return false
}

const FILE_COMMANDS = new Set([
  'cat',
  'cd',
  'chmod',
  'cp',
  'ln',
  'mkdir',
  'mv',
  'rm',
  'rmdir',
  'tee',
  'touch',
])

function normalize(parts: string[]): string[] {
  const out: string[] = []
  for (const p of parts) {
    if (p === '..') out.pop()
    else if (p && p !== '.') out.push(p)
  }
  return out
}

/** Lexically checks whether `path` (relative to `root`) leaves it; ~ and $HOME always count. */
export function isOutside(path: string, root: string): boolean {
  if (HARMLESS_TARGETS.has(path)) return false
  if (/^(~|\$HOME|\$\{HOME\})/.test(path)) return true
  const sep = /[\\/]+/
  const rootParts = normalize(root.split(sep))
  const absolute = path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(path)
  if (!absolute && !path.split(sep).includes('..')) return false
  const parts = normalize(absolute ? path.split(sep) : [...rootParts, ...path.split(sep)])
  const caseFold = /^[A-Za-z]:/.test(root)
  const same = (a = '', b = '') => (caseFold ? a.toLowerCase() === b.toLowerCase() : a === b)
  return parts.length < rootParts.length || rootParts.some((p, i) => !same(p, parts[i]))
}

function outsidePaths(seg: Segment, root: string): string[] {
  const [cmd = '', ...args] = commandWords(seg)
  const candidates = FILE_COMMANDS.has(cmd)
    ? args.filter((a) => !a.startsWith('-')).map((a) => a.replace(/^--?[\w-]+=/, ''))
    : []
  return [...candidates, ...seg.redirectTargets].filter((p) => isOutside(p, root))
}

const THREE_WORD = new Set(['npm run', 'pnpm run', 'yarn run', 'bun run', 'docker compose'])

/** The "Always allow" key for a segment, or null when a rule could hide something else. */
function rulePrefix(seg: Segment): string | null {
  if (seg.writes || seg.substitution) return null
  const words = commandWords(seg)
  if (!words.length) return null
  const two = words.slice(0, 2).join(' ')
  const n = THREE_WORD.has(two) ? 3 : words[1]?.startsWith('-') ? 1 : 2
  return words.slice(0, n).join(' ')
}

export interface CommandAnalysis {
  /** Every part is a known read-only command. */
  safe: boolean
  risky: boolean
  outside: string[]
  /** Rule keys for the parts that are not read-only; null entries cannot be always-allowed. */
  rules: (string | null)[]
}

export function analyzeCommand(command: string, root: string): CommandAnalysis {
  const segments = splitCommand(command)
  const unsafe = segments.filter((s) => !isSafe(s))
  return {
    safe: segments.length > 0 && unsafe.length === 0,
    risky: segments.some(isRisky),
    outside: segments.flatMap((s) => outsidePaths(s, root)),
    rules: unsafe.map(rulePrefix),
  }
}
