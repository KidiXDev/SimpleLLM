const MAX_LENGTH = 80
const EXCERPT = 1500

export function titlePrompt(user: string, reply: string) {
  return [
    {
      role: 'system' as const,
      content:
        'You name chat conversations. Reply with a 3-6 word title only. No quotes, no labels, no explanation, no trailing punctuation.',
    },
    {
      role: 'user' as const,
      content: `Title this conversation.\n\n<conversation>\nUser: ${user.slice(0, EXCERPT)}\n\nAssistant: ${reply.slice(0, EXCERPT)}\n</conversation>`,
    },
  ]
}

export function cleanTitle(raw: string): string {
  const lines = raw
    .replace(/<think>[\s\S]*?(<\/think>|$)/gi, '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
  const line = lines[0]?.endsWith(':') && lines[1] ? lines[1] : (lines[0] ?? '')
  return line
    .replace(/^(chat |conversation )?title\s*:\s*/i, '')
    .replace(/^[#>*_`"'“”‘’\s-]+|[*_`"'“”‘’\s.!:;,-]+$/g, '')
    .slice(0, MAX_LENGTH)
    .trim()
}
