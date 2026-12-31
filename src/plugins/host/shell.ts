// A small shell splitter for permission checks, for sh, cmd.exe and PowerShell. It is deliberately conservative:
// anything it cannot classify is treated as a normal command that needs approval.
// shortcut: judges the text of a command, not what a script it starts does; a sandbox would.

type Shell = 'sh' | 'cmd' | 'powershell'

export interface Segment {
  words: string[]
  piped: boolean
  writes: boolean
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

const ESCAPES: Record<Shell, string> = { sh: '\\', cmd: '^', powershell: '`' }
const POWERSHELL = /(^|[\\/])(powershell|pwsh)(\.exe)?$/i
const isPowerShell = (word: string) => POWERSHELL.test(word)
const POWERSHELL_VARIABLE = /^(\[[\w.[\]]+\] ?)?\$\S*( ?[-+*/%])?$/

export function splitCommand(command: string, shell: Shell = 'sh'): Segment[] {
  const escape = ESCAPES[shell]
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
    if (ch === escape && !(shell === 'cmd' && quote)) {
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
    if (shell === 'cmd' && ch === '"' && word.endsWith('\\') && seg.words.some(isPowerShell)) {
      word = `${word.slice(0, -1)}"`
      quote = quote ? null : '"'
      continue
    }
    if (quote === '"') {
      if (ch === '"') quote = null
      else word += ch
      continue
    }
    if (ch === '"' || (ch === "'" && shell !== 'cmd')) {
      quote = ch
      inWord = true
      continue
    }
    if (ch === ' ' || ch === '\t') {
      endWord()
      continue
    }
    if (shell === 'cmd' && ch === ';') {
      // cmd.exe only ends the word, but PowerShell gets it and starts a new command there.
      endWord()
      seg.words.push(ch)
      continue
    }
    if (shell === 'powershell') {
      if (ch === ',') {
        endWord()
        continue
      }
      if ('(){}'.includes(ch)) {
        if (ch === '(') seg.substitution = true
        endSegment(false)
        continue
      }
      if (ch === '=' && POWERSHELL_VARIABLE.test([...seg.words, word].join(' ').trim())) {
        endSegment(false)
        continue
      }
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

const PREFIXES = new Set([
  '!',
  ';',
  'call',
  'command',
  'do',
  'else',
  'env',
  'exec',
  'nohup',
  'return',
  'then',
  'time',
])

const isPrefix = (word: string) => /^[A-Za-z_][A-Za-z0-9_]*=/.test(word) || PREFIXES.has(word)

const commandWords = (seg: Segment) => {
  const start = seg.words.findIndex((w) => !isPrefix(w))
  return start === -1 ? [] : seg.words.slice(start)
}

const WINDOWS_SHELL_PATH = /^.*[\\/](?=(cmd|powershell|pwsh)$)/

function fromWindows(seg: Segment, shell: Shell): Segment {
  const loop = shell === 'powershell' && /^in$/i.test(seg.words[1] ?? '')
  const words = loop ? seg.words.slice(2) : seg.words
  const start = words.findIndex((w) => !isPrefix(w.toLowerCase()))
  return {
    ...seg,
    words: words.map((w, i) => {
      if (i > start) return w.replace(/^\/(?=[A-Za-z?](:|$))/, '-')
      const name = w.toLowerCase().replace(/^@|\.(exe|cmd|bat)$/g, '')
      // PowerShell names can start with their module, such as `Module\Get-Item`.
      return name.replace(shell === 'powershell' ? /^.*[\\/]/ : WINDOWS_SHELL_PATH, '')
    }),
  }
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
  'cmd',
  'powershell',
  'pwsh',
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

interface InlineScript {
  shell: Shell
  /** Null when the check cannot read it, such as an encoded one. */
  text: string | null
}

const POWERSHELL_SWITCHES = /^-(nop(rofile)?|nol(ogo)?|noni(nteractive)?|noe(xit)?|sta|mta)$/i
const POWERSHELL_OPTIONS = /^-(ep|ex\w*|o(utputformat)?|inputformat|w(indowstyle)?|v(ersion)?|wd)$/i

function powerShellScript(args: string[]): InlineScript | null {
  const script = (from: number): InlineScript => {
    const text = args.slice(from).join(' ').trim()
    return { shell: 'powershell', text: text === '' || text === '-' ? null : text }
  }
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] ?? ''
    if (/^-f(ile)?$/i.test(arg)) return null
    if (/^-c(o(m(m(a(nd?)?)?)?)?)?$/i.test(arg)) return script(i + 1)
    if (POWERSHELL_OPTIONS.test(arg)) i++
    else if (!POWERSHELL_SWITCHES.test(arg))
      return script(/^[-/\u2013-\u2015]/.test(arg) ? args.length : i)
  }
  return script(args.length)
}

function inlineScript(cmd: string, args: string[]): InlineScript | null {
  if (isPowerShell(cmd)) return powerShellScript(args)
  if (cmd === 'cmd') {
    const flag = args.findIndex((a) => /^[-/][ck]$/i.test(a))
    return { shell: 'cmd', text: flag === -1 ? null : args.slice(flag + 1).join(' ') }
  }
  if (!['sh', 'bash', 'zsh', 'fish'].includes(cmd)) return null
  const flag = args.findIndex((a) => /^-[a-z]*c[a-z]*$/.test(a))
  return flag === -1 ? null : { shell: 'sh', text: args[flag + 1] ?? null }
}

const isBroad = (target: string, cwd: string, roots: readonly string[]) =>
  BROAD_TARGETS.has(target) ||
  roots.some((root) => contains(target.replace(/[\\/]\*(\.\*)?$/, ''), root, cwd))

const POWERSHELL_DELETE = new Set(['del', 'erase', 'rd', 'remove-item', 'ri', 'rm', 'rmdir'])
const POWERSHELL_EACH = new Set(['%', 'foreach', 'foreach-object'])
const POWERSHELL_CHANGE =
  /^(add|clear|disable|dismount|enable|format|grant|initialize|install|invoke|mount|new|register|remove|repair|reset|resize|restart|restore|revoke|set|start|stop|suspend|uninstall|unregister|update)-/
const POWERSHELL_HARMLESS = new Set([
  'add-content',
  'add-member',
  'clear-content',
  'clear-host',
  'clear-variable',
  'format-custom',
  'format-hex',
  'format-list',
  'format-table',
  'format-wide',
  'invoke-restmethod',
  'invoke-webrequest',
  'new-guid',
  'new-item',
  'new-object',
  'new-timespan',
  'remove-item',
  'remove-variable',
  'set-content',
  'set-location',
  'set-strictmode',
  'set-variable',
  'start-sleep',
])
const POWERSHELL_RISKY = new Set([
  'icm',
  'iex',
  'iwmi',
  'kill',
  'rp',
  'sajb',
  'saps',
  'sasv',
  'sc',
  'si',
  'sp',
  'spps',
  'spsv',
  'start',
])
const DOTNET_CALL = /(\[[\w.[\]]+\]|\$\w+)::(\w+)/
const DOTNET_HARMLESS =
  /^\[(system\.)?(char|console|convert|datetime|datetimeoffset|double|enum|environment|guid|int|io\.path|long|math|net\.servicepointmanager|regex|string|text\.encoding|timespan|version)\]$/i
const POWERSHELL_DYNAMIC = /(^|[\s;|({])[&.]\s*["']?[$(]/

function callsRiskyMethod(word: string): boolean {
  if (/\.(delete|kill|terminate)$/i.test(word)) return true
  const [, type = '', method = ''] = DOTNET_CALL.exec(word) ?? []
  if (!type || /^(exists|get|read)/i.test(method)) return false
  return !DOTNET_HARMLESS.test(type) || /^set/i.test(method)
}

function isRiskyPowerShell(seg: Segment, cwd: string, roots: readonly string[]): boolean {
  const [cmd = '', ...args] = commandWords(seg)
  if (POWERSHELL_RISKY.has(cmd) || seg.words.some(callsRiskyMethod)) return true
  if (POWERSHELL_CHANGE.test(cmd) && !POWERSHELL_HARMLESS.has(cmd)) return true
  if (POWERSHELL_EACH.has(cmd) && args.some((a) => callsRiskyMethod(`.${a}`))) return true
  if (!POWERSHELL_DELETE.has(cmd)) return false
  const targets = args.filter((a) => !a.startsWith('-'))
  if (seg.piped || seg.substitution || !targets.length) return true
  return targets.some((t) => t.includes('$') || isBroad(t, cwd, roots))
}

function isRisky(seg: Segment, cwd: string, roots: readonly string[]): boolean {
  const words = commandWords(seg)
  const [cmd = '', ...args] = words
  if (ALWAYS_RISKY.has(cmd) || cmd.startsWith('mkfs')) return true
  if (seg.piped && INTERPRETERS.has(cmd)) return true
  if (args.some((a) => RECURSIVE_DELETE[cmd]?.test(a))) {
    return args.some((a) => isBroad(a, cwd, roots))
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

const POWERSHELL_FILE_COMMANDS = new Set([
  'ac',
  'add-content',
  'clc',
  'clear-content',
  'compress-archive',
  'copy-item',
  'cpi',
  'epcsv',
  'expand-archive',
  'export-csv',
  'gc',
  'get-content',
  'invoke-restmethod',
  'invoke-webrequest',
  'irm',
  'iwr',
  'mi',
  'move-item',
  'new-item',
  'ni',
  'out-file',
  'push-location',
  'pushd',
  'remove-item',
  'rename-item',
  'ri',
  'rni',
  'set-content',
  'set-location',
  'sl',
  'tee-object',
])
const POWERSHELL_PROVIDER = /^(\w+::|\w{2,}:\\)/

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

function contains(folder: string, path: string, cwd: string): boolean {
  const resolved = (p: string) =>
    normalize((isAbsolute(p) ? p : `${cwd}/${p}`).split(SEPARATOR)).map((part) =>
      onWindows(cwd) ? part.toLowerCase() : part,
    )
  const parts = resolved(path)
  return resolved(folder).every((part, i) => part === parts[i])
}

export function isOutside(path: string, cwd: string, roots: readonly string[] = [cwd]): boolean {
  if (HARMLESS_TARGETS.has(path)) return false
  if (/^(~|\$HOME|\$\{HOME\}|\$env:|%\w+%)/i.test(path)) return true
  return !roots.some((root) => contains(root, path, cwd))
}

function outsidePaths(seg: Segment, cwd: string, roots: readonly string[]): string[] {
  const [cmd = '', ...args] = commandWords(seg)
  const candidates = FILE_COMMANDS.has(cmd)
    ? args.filter((a) => !a.startsWith('-')).map((a) => a.replace(/^--?[\w-]+=/, ''))
    : []
  return [...candidates, ...seg.redirectTargets].filter((p) => isOutside(p, cwd, roots))
}

function outsidePowerShellPaths(seg: Segment, cwd: string, roots: readonly string[]): string[] {
  const [cmd = '', ...args] = commandWords(seg)
  if (!POWERSHELL_FILE_COMMANDS.has(cmd)) return outsidePaths(seg, cwd, roots)
  const paths = args.map((a) => a.replace(/^-\w+:/, '')).filter((a) => !a.startsWith('-'))
  return [...paths, ...seg.redirectTargets].filter(
    (p) => POWERSHELL_PROVIDER.test(p) || isOutside(p, cwd, roots),
  )
}

const THREE_WORD = new Set(['npm run', 'pnpm run', 'yarn run', 'bun run', 'docker compose'])

function rulePrefix(seg: Segment): string | null {
  if (seg.writes || seg.substitution) return null
  const words = commandWords(seg)
  if (!words.length || inlineScript(words[0] ?? '', words.slice(1))) return null
  const two = words.slice(0, 2).join(' ')
  const n = THREE_WORD.has(two) ? 3 : words[1]?.startsWith('-') ? 1 : 2
  return words.slice(0, n).join(' ')
}

export interface CommandAnalysis {
  safe: boolean
  risky: boolean
  outside: string[]
  rules: (string | null)[]
}

type Findings = Pick<CommandAnalysis, 'risky' | 'outside'>

const UNREADABLE: Findings = { risky: true, outside: [] }

const merge = (findings: Findings[]): Findings => ({
  risky: findings.some((f) => f.risky),
  outside: findings.flatMap((f) => f.outside),
})

const segmentsOf = (command: string, shell: Shell) => {
  const segments = splitCommand(command, shell)
  return shell === 'sh' ? segments : segments.map((s) => fromWindows(s, shell))
}

function inspectInline(seg: Segment, cwd: string, roots: readonly string[]): Findings[] {
  const [cmd = '', ...args] = commandWords(seg)
  const script = inlineScript(cmd, args)
  if (!script) return []
  if (script.text === null) return [UNREADABLE]
  if (script.shell === 'powershell') return [inspectPowerShell(script.text, cwd, roots)]
  const segments = segmentsOf(script.text, script.shell)
  if (segments.some((s) => s.substitution)) return [UNREADABLE]
  return [inspect(segments, cwd, roots)]
}

const inspect = (segments: Segment[], cwd: string, roots: readonly string[]): Findings =>
  merge(
    segments.flatMap((seg) => [
      { risky: isRisky(seg, cwd, roots), outside: outsidePaths(seg, cwd, roots) },
      ...inspectInline(seg, cwd, roots),
    ]),
  )

function inspectPowerShell(script: string, cwd: string, roots: readonly string[]): Findings {
  const text = script.replace(/\$\{([\w:]+)\}/g, '$$$1')
  if (POWERSHELL_DYNAMIC.test(text)) return UNREADABLE
  return merge(
    segmentsOf(text, 'powershell').flatMap((seg) => [
      {
        risky: isRisky(seg, cwd, roots) || isRiskyPowerShell(seg, cwd, roots),
        outside: outsidePowerShellPaths(seg, cwd, roots),
      },
      ...inspectInline(seg, cwd, roots),
      // A string runs the commands in its $(...).
      ...[...seg.words, ...seg.redirectTargets]
        .filter((w) => w.includes('$('))
        .map((w) => inspectPowerShell(w.slice(w.indexOf('$(') + 2), cwd, roots)),
    ]),
  )
}

export function analyzeCommand(
  command: string,
  cwd: string,
  roots: readonly string[] = [cwd],
): CommandAnalysis {
  const segments = segmentsOf(command, onWindows(cwd) ? 'cmd' : 'sh')
  const unsafe = segments.filter((s) => !isSafe(s))
  return {
    safe: segments.length > 0 && unsafe.length === 0,
    ...inspect(segments, cwd, roots),
    rules: unsafe.map(rulePrefix),
  }
}
