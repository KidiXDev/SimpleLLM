import { expect, it } from 'vite-plus/test'

import { parseCreatedFile, pendingFileName } from './tools'

it('reads files from tool arguments and rejects broken ones', () => {
  expect(parseCreatedFile('{"name":"a.csv","content":"x,y"}')).toEqual({
    name: 'a.csv',
    content: 'x,y',
  })
  expect(parseCreatedFile('{"name":"../a.json","content":{"b":1}}')).toEqual({
    name: '.._a.json',
    content: '{\n  "b": 1\n}',
  })
  expect(parseCreatedFile('{"name":"a.json"}')).toBeNull()
  expect(parseCreatedFile('{"name":"a.json","content":"cut o')).toBeNull()
})

it('finds the file name before the arguments are complete', () => {
  expect(pendingFileName('{"name": "data.js')).toBeUndefined()
  expect(pendingFileName('{"name": "data.json", "content": "{')).toBe('data.json')
})
