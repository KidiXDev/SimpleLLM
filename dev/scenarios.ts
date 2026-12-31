type Call = [name: string, args: Record<string, unknown>]

/** One reply of the fake model. */
export interface Turn {
  reasoning?: string
  text?: string
  calls?: Call[]
  /** Answers with HTTP 500 and this message instead. */
  error?: string
}

export interface Scenario {
  about: string
  prompt: string
  /** Runs in an Agent chat with this permission mode. */
  permission?: 'auto' | 'manual' | 'plan'
  turns: Turn[]
  /** Starts over after the last turn, forever. */
  endless?: boolean
}

export const DEMO_FOLDER = '/demo/app'

export const DEMO_FILES: Record<string, string> = {
  'package.json': '{\n  "name": "demo",\n  "scripts": { "test": "vitest run" }\n}\n',
  'AGENTS.md': 'Keep functions small.\n',
  'src/index.ts': "export { isLeapYear } from './date'\n",
  'src/date.ts':
    'export function isLeapYear(year: number) {\n  return year % 4 === 0\n}\n\nexport const DAYS = 365\n',
}

const STEPS = ['Find the leap year bug', 'Fix the rule', 'Add a test', 'Run the tests']

const tasks = (done: number): Call => [
  'update_todos',
  {
    todos: STEPS.map((text, i) => ({
      text,
      status: i < done ? 'done' : i === done ? 'active' : 'pending',
    })),
  },
]

const FIX: Call = [
  'edit_file',
  {
    path: 'src/date.ts',
    old_string: 'return year % 4 === 0',
    new_string: 'return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0',
  },
]

const CITIES = Array.from({ length: 40 }, (_, id) => ({
  id,
  city: `City ${id}`,
  rainy: id % 2 > 0,
}))

const MARKDOWN = `## Everything at once

A paragraph with **bold**, _italic_, \`inline code\` and a [link](https://example.com).

- First point
- Second point
  1. Nested step
  2. Another step

| City | Rain (mm) |
| ---- | --------: |
| Kyoto | 1,522 |
| Oslo | 763 |

\`\`\`ts
export const add = (a: number, b: number) => a + b
\`\`\`

> A quote to finish.

$$e = mc^2$$`

const PARAGRAPHS = Array.from(
  { length: 14 },
  (_, i) =>
    `Part ${i + 1} goes on for a few lines, so that the page has to scroll while the words arrive. It says little, but it says it at length, and it wraps at every width the window can have.`,
).join('\n\n')

const LONG_LINES = [
  "import { get } from './http'",
  '',
  `const cities = [${CITIES.map(({ city }) => `'${city}'`).join(', ')}]`,
  `const token = '${'a1b2c3d4'.repeat(40)}'`,
  '',
  'export const load = () => get(token, cities)',
].join('\n')

/** The name of a scenario is also the name of the model that plays it. */
export const scenarios: Record<string, Scenario> = {
  chat: {
    about: 'Thinking, then every kind of Markdown',
    prompt: 'Show me some formatting',
    turns: [{ reasoning: 'A sample of each element will do.', text: MARKDOWN }],
  },
  long: {
    about: 'Long thinking and a long answer, to watch the page scroll',
    prompt: 'Explain it at length',
    turns: [{ reasoning: PARAGRAPHS, text: PARAGRAPHS }],
  },
  search: {
    about: 'Two web searches, then an answer',
    prompt: 'Which city gets the most rain?',
    turns: [
      { reasoning: 'I should look this up.', calls: [['web_search', { query: 'rainiest city' }]] },
      { reasoning: 'One more source.', calls: [['web_search', { query: 'yearly rain by city' }]] },
      { reasoning: 'That is enough.', text: 'It is **Mawsynram**, in India.' },
    ],
  },
  file: {
    about: 'Text, a file card, then more text',
    prompt: 'Give me rainy cities as JSON',
    turns: [
      {
        reasoning: 'A file fits best.',
        text: 'Here is the list as a file.',
        calls: [['create_file', { name: 'cities.json', content: JSON.stringify(CITIES, null, 2) }]],
      },
      { text: 'It has **40 cities**.' },
    ],
  },
  error: {
    about: 'The provider answers with an error',
    prompt: 'Hello',
    turns: [{ error: 'The model is overloaded' }],
  },
  files: {
    about: 'A Markdown file and a script with very long lines',
    prompt: 'Write the notes and the script',
    turns: [
      {
        calls: [
          ['create_file', { name: 'notes.md', content: `${MARKDOWN}\n\n${PARAGRAPHS}` }],
          ['create_file', { name: 'script.ts', content: LONG_LINES }],
        ],
      },
      { text: 'Both files are ready.' },
    ],
  },
  agent: {
    about: 'A full task: reads, edits, runs a command, keeps the task list',
    prompt: 'isLeapYear(1900) is wrong, fix it',
    permission: 'auto',
    turns: [
      {
        reasoning: 'Look at the code first.',
        calls: [tasks(0), ['read_file', { path: 'src/date.ts' }], ['grep', { pattern: 'isLeap' }]],
      },
      { calls: [tasks(1), FIX] },
      {
        calls: [
          tasks(2),
          [
            'write_file',
            {
              path: 'src/date.test.ts',
              content: "it('knows 1900', () => expect(isLeapYear(1900)).toBe(false))\n",
            },
          ],
        ],
      },
      { calls: [tasks(3), ['run_command', { command: 'npm test' }]] },
      { calls: [tasks(4)] },
      { text: 'Fixed `isLeapYear` in `src/date.ts` and added a test. All tests pass.' },
    ],
  },
  approval: {
    about: 'Waits for approval of an edit, then of a risky command',
    prompt: 'Fix it and push',
    permission: 'manual',
    turns: [
      { calls: [['read_file', { path: 'src/date.ts' }]] },
      { calls: [FIX] },
      { calls: [['run_command', { command: 'git push --force' }]] },
      { text: 'Fixed and pushed.' },
    ],
  },
  mcp: {
    about: 'Asks before it calls the tool of an MCP server',
    prompt: 'Open a ticket for the leap year bug',
    permission: 'manual',
    turns: [
      {
        calls: [
          ['mcp__tickets__create', { path: 'src/date.ts', title: 'isLeapYear(1900) is wrong' }],
        ],
      },
      { text: 'I opened ticket **#7**.' },
    ],
  },
  plan: {
    about: 'Ends with a plan to approve',
    prompt: 'Plan the leap year fix',
    permission: 'plan',
    turns: [
      { calls: [['read_file', { path: 'src/date.ts' }]] },
      { calls: [['submit_plan', { plan: '1. Fix the rule in `src/date.ts`\n2. Add a test' }]] },
    ],
  },
  loop: {
    about: 'Repeats the same two calls until the app steps in',
    prompt: 'Get stuck',
    permission: 'auto',
    turns: [
      { calls: [['read_file', { path: 'src/date.ts' }]] },
      { calls: [['glob', { pattern: 'src/*.ts' }]] },
    ],
    endless: true,
  },
}
