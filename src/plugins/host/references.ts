const MENTION = /(?:^|\s)@(?:"([^"]+)"|(\S+))/g
const SLASH = /(?:^|\s)\/([\w-]+)(?=[\s.,;:!?)]|$)/g

const unique = (list: string[]) => [...new Set(list)]

/** The files a message mentions with `@path` or `@"path with spaces"`. */
export const mentionedPaths = (text: string) =>
  unique(
    [...text.matchAll(MENTION)].map(
      ([, quoted, plain = '']) => quoted ?? plain.replace(/[.,;:!?)\]]+$/, ''),
    ),
  ).filter(Boolean)

/** The names a message uses as `/name`. */
export const slashNames = (text: string) =>
  unique([...text.matchAll(SLASH)].map(([, name = '']) => name))

export const mention = (path: string) => (/\s/.test(path) ? `@"${path}"` : `@${path}`)

/** The mention being typed at the end of `text`, and where it starts. */
export function openMention(text: string): { query: string; start: number } | null {
  const match = /(?:^|\s)@(?:"([^"]*)|([^\s"]*))$/.exec(text)
  if (!match) return null
  return { query: match[1] ?? match[2] ?? '', start: text.lastIndexOf('@') }
}
