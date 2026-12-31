const MENTION = /(?:^|\s)@(?:"([^"]+)"|(\S+))/g
const SLASH = /(?:^|\s)\/([\w-]+)(?=[\s.,;:!?)]|$)/g

const TOKEN = /(^|\s)(@"[^"]+"|@\S+|\/[\w-]+(?=[\s.,;:!?)]|$))/g
const TRAILING = /[.,;:!?)\]]+$/

const unique = (list: string[]) => [...new Set(list)]

export const mentionedPaths = (text: string) =>
  unique(
    [...text.matchAll(MENTION)].map(
      ([, quoted, plain = '']) => quoted ?? plain.replace(TRAILING, ''),
    ),
  ).filter(Boolean)

export const slashNames = (text: string) =>
  unique([...text.matchAll(SLASH)].map(([, name = '']) => name))

export const mention = (path: string) => (/\s/.test(path) ? `@"${path}"` : `@${path}`)

export function openMention(text: string): { query: string; start: number } | null {
  const match = /(?:^|\s)@(?:"([^"]*)|([^\s"]*))$/.exec(text)
  if (!match) return null
  return { query: match[1] ?? match[2] ?? '', start: text.lastIndexOf('@') }
}

export interface TextPart {
  text: string
  kind?: 'command' | 'mention'
}

export function splitReferences(
  text: string,
  accepts: {
    command(name: string, leading: boolean): boolean
    path(path: string): boolean
  },
): TextPart[] {
  const parts: TextPart[] = []
  let end = 0
  for (const match of text.matchAll(TOKEN)) {
    const [, space = '', found = ''] = match
    const start = match.index + space.length
    const isMention = found.startsWith('@')
    const token = isMention && !found.startsWith('@"') ? found.replace(TRAILING, '') : found
    const known = isMention
      ? accepts.path(token.slice(1).replaceAll('"', ''))
      : accepts.command(token.slice(1), start === 0)
    if (!known) continue
    if (start > end) parts.push({ text: text.slice(end, start) })
    parts.push({ text: token, kind: isMention ? 'mention' : 'command' })
    end = start + token.length
  }
  if (end < text.length) parts.push({ text: text.slice(end) })
  return parts
}
