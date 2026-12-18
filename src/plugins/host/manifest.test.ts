import { describe, expect, it } from 'vite-plus/test'

import { parseManifest, satisfies } from './manifest'

const valid = { id: 'me.tool', name: 'Tool', version: '0.1.0', host: '^1.0.0' }
const parse = (extra: object) => () => parseManifest(JSON.stringify({ ...valid, ...extra }))

describe('plugin manifests', () => {
  it('matches host versions the way npm ranges do', () => {
    const cases: [string, string, boolean][] = [
      ['1.4.0', '^1.0.0', true],
      ['2.0.0', '^1.0.0', false],
      ['0.3.1', '^0.3.0', true],
      ['0.4.0', '^0.3.0', false],
      ['1.2.9', '~1.2.0', true],
      ['1.3.0', '~1.2.0', false],
      ['1.0.0', '>=0.9.0', true],
      ['1.0.0', '1.0.0', true],
      ['1.0.1', '1.0.0', false],
      ['1.0.0', '*', true],
      ['1.0.0', '1.x', false],
    ]
    for (const [version, range, ok] of cases) expect(satisfies(version, range), range).toBe(ok)
  })

  it('accepts a minimal local manifest with defaults', () => {
    expect(parse({})()).toEqual({
      ...valid,
      description: '',
      publisher: 'Local',
      permissions: [],
      main: 'main.js',
      contributes: {},
    })
  })

  it('rejects manifests a local plugin cannot use', () => {
    expect(() => parseManifest('{')).toThrow('not valid JSON')
    expect(parse({ id: 'Bad Id' })).toThrow('"id" may only use')
    expect(parse({ version: '1.0' })).toThrow('"version" must look like 1.0.0')
    expect(parse({ name: '' })).toThrow('manifest.json needs "name"')
    expect(parse({ permissions: ['fs:all'] })).toThrow('Unknown permission: fs:all')
    expect(parse({ contributes: { modes: [] } })).toThrow('cannot contribute modes')
    expect(parse({ main: 'main.ts' })).toThrow('"main" must be a .js file')
  })
})
