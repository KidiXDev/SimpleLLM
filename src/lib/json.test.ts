import { expect, it } from 'vite-plus/test'

import { jsonProblem } from './json'

it('accepts what JSON.parse accepts', () => {
  expect(jsonProblem('{ "a": [1.5e3, null, true, "x\\n\\u00e9 é"], "b": {}, "c": [] }')).toBeNull()
})

it('points at the first mistake', () => {
  const cases: [text: string, line: number, character: number, expected: string][] = [
    ['', 0, 0, 'a value'],
    ['{\n  "a": 1,\n}', 2, 0, 'a name in double quotes'],
    ['{\n  "a": oops\n}', 1, 7, 'a value'],
    ['{\n  "a" 1 }', 1, 6, ':'],
    ['{ "a": 1\n  "b": 2 }', 1, 2, ', or }'],
    ['["a" "b"]', 0, 5, ', or ]'],
    ['{ "a": "C:\\dir" }', 0, 7, 'a value'],
    ['{\n  "a":', 1, 6, 'a value'],
    ['{} {}', 0, 3, 'the end'],
  ]
  for (const [text, line, character, expected] of cases) {
    const message = `Line ${line + 1}: expected ${expected}`
    expect(jsonProblem(text), text).toEqual({ message, line, character })
  }
})
