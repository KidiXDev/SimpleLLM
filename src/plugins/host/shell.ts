// A small shell splitter for permission checks, for sh and cmd.exe. It is deliberately conservative:
// anything it cannot classify is treated as a normal command that needs approval.
// shortcut: judges the text of a command, not what a script it starts does; a sandbox would.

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

const HARMLESS_TARGETS = new Set(['/dev/null', '/dev/stdout', '/dev/stderr', 'nul', 'NUL'])

const onWindows = (cwd: string) => /^[A-Za-z]:/.test(cwd)

export function splitCommand(command: string, windows = false): Segment[] {
  const escape = windows ? '^' : '\\'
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
    if (ch === escape && !(windows && quote)) {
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
    if (ch === '"' || (ch === "'" && !windows)) {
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

/** cmd.exe ignores case and marks flags with a slash; both become the form used for sh. */
const fromWindows = (seg: Segment): Segment => ({
  ...seg,
  words: seg.words.map((w, i) =>
    i
      ? w.replace(/^\/(?=[A-Za-z?](:|$))/, '-')
      : w.toLowerCase().replace(/^@|\.(exe|cmd|bat)$/g, ''),
  ),
})

const PREFIXES = new Set([
  '!',
  'call',
  'command',
  'do',
  'else',
  'env',
  'exec',
  'nohup',
  'then',
  'time',
])

/** The words after leading VAR=value assignments and words that only start another command. */
const commandWords = (seg: Segment) => {
  const start = seg.words.findIndex((w) => !/^[A-Za-z_][A-Za-z0-9_]*=/.test(w) && !PREFIXES.has(w))
  return start === -1 ? [] : seg.words.slice(start)
}

const SAFE = new Set([
  'basename',
  'cat',
  'cd',
  'cut',
  'date',
  'diff',
  'dir',
  'dirname',
  'du',
  'echo',
  'false',
  'file',
  'find',
  'findstr',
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
  'where',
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
  'diskpart',
  'doas',
  'eval',
  'format',
  'halt',
  'icacls',
  'mkfs',
  'poweroff',
  'reboot',
  'reg',
  'runas',
  'shutdown',
  'su',
  'sudo',
  'takeown',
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
const BROAD_TARGETS = new Set(['/', '~', '.', '..', '*', './*', '~/', '*.*', '.\\*'])

const RECURSIVE_DELETE: Record<string, RegExp> = {
  rm: /^(-[a-zA-Z]*[rR]|--recursive$)/,
  del: /^-s/i,
  erase: /^-s/i,
  rd: /^-s/i,
  rmdir: /^-s/i,
}

/** Whether a shell gets its commands as text, which this check does not look into. */
function runsInlineScript(cmd: string, args: string[]): boolean {
  if (['cmd', 'powershell', 'pwsh'].includes(cmd)) return !args.some((a) => /^-file$/i.test(a))
  return ['sh', 'bash', 'zsh', 'fish'].includes(cmd) && args.some((a) => /^-[a-z]*c$/.test(a))
}

function isRisky(seg: Segment, cwd: string, roots: readonly string[]): boolean {
  const words = commandWords(seg)
  const [cmd = '', ...args] = words
  if (ALWAYS_RISKY.has(cmd) || cmd.startsWith('mkfs')) return true
  if (seg.piped && INTERPRETERS.has(cmd)) return true
  if (runsInlineScript(cmd, args)) return true
  if (args.some((a) => RECURSIVE_DELETE[cmd]?.test(a))) {
    return args.some((a) => BROAD_TARGETS.has(a) || roots.some((root) => contains(a, root, cwd)))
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
  'chdir',
  'chmod',
  'copy',
  'cp',
  'del',
  'erase',
  'ln',
  'md',
  'mkdir',
  'mklink',
  'move',
  'mv',
  'rd',
  'ren',
  'rm',
  'rmdir',
  'robocopy',
  'tee',
  'touch',
  'type',
  'xcopy',
])

function normalize(parts: string[]): string[] {
  const out: string[] = []
  for (const p of parts) {
    if (p === '..') out.pop()
    else if (p && p !== '.') out.push(p)
  }
  return out
}

const SEPARATOR = /[\\/]+/
const isAbsolute = (path: string) => /^([\\/]|[A-Za-z]:)/.test(path)

/** Lexically checks whether `path` is `folder` or lies in it. Relative paths start at `cwd`. */
function contains(folder: string, path: string, cwd: string): boolean {
  const resolved = (p: string) =>
    normalize((isAbsolute(p) ? p : `${cwd}/${p}`).split(SEPARATOR)).map((part) =>
      onWindows(cwd) ? part.toLowerCase() : part,
    )
  const parts = resolved(path)
  return resolved(folder).every((part, i) => part === parts[i])
}

/** Whether `path`, relative to `cwd`, is in none of the `roots`; ~ and $HOME always count. */
export function isOutside(path: string, cwd: string, roots: readonly string[] = [cwd]): boolean {
  if (HARMLESS_TARGETS.has(path)) return false
  if (/^(~|\$HOME|\$\{HOME\}|%\w+%)/.test(path)) return true
  return !roots.some((root) => contains(root, path, cwd))
}

function outsidePaths(seg: Segment, cwd: string, roots: readonly string[]): string[] {
  const [cmd = '', ...args] = commandWords(seg)
  const candidates = FILE_COMMANDS.has(cmd)
    ? args.filter((a) => !a.startsWith('-')).map((a) => a.replace(/^--?[\w-]+=/, ''))
    : []
  return [...candidates, ...seg.redirectTargets].filter((p) => isOutside(p, cwd, roots))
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

/** Judges a command that runs in `cwd` and may use every folder in `roots`. */
export function analyzeCommand(
  command: string,
  cwd: string,
  roots: readonly string[] = [cwd],
): CommandAnalysis {
  const windows = onWindows(cwd)
  const split = splitCommand(command, windows)
  const segments = windows ? split.map(fromWindows) : split
  const unsafe = segments.filter((s) => !isSafe(s))
  return {
    safe: segments.length > 0 && unsafe.length === 0,
    risky: segments.some((s) => isRisky(s, cwd, roots)),
    outside: segments.flatMap((s) => outsidePaths(s, cwd, roots)),
    rules: unsafe.map(rulePrefix),
  }
}
