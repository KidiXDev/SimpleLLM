import { describe, expect, it } from 'vite-plus/test'

import { parseManifest, satisfies, settingValue } from './manifest'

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
      contributes: { modes: [], settings: [] },
    })
  })

  it('accepts modes and every setting type', () => {
    const settings = [
      { key: 'n', label: 'N', type: 'number', default: 1, min: 0, max: 5 },
      { key: 't', label: 'T', type: 'text', default: '' },
      { key: 'm', label: 'M', type: 'text', default: '', multiline: true },
      { key: 'j', label: 'J', type: 'text', default: '{}', language: 'json' },
      { key: 'b', label: 'B', type: 'boolean', default: true },
      {
        key: 's',
        label: 'S',
        type: 'select',
        default: 'a',
        options: [{ value: 'a', label: 'A' }],
      },
    ]
    const modes = [{ id: 'draft', label: 'Draft' }]
    expect(parse({ contributes: { modes, settings } })().contributes).toEqual({
      modes: [{ id: 'draft', label: 'Draft', folder: false }],
      settings,
    })
  })

  it('falls back to the default when a saved setting is not valid', () => {
    const number = { key: 'n', label: 'N', type: 'number', default: 1, min: 0, max: 5 } as const
    expect(settingValue(number, 9)).toBe(5)
    expect(settingValue(number, 'x')).toBe(1)
    const options = [{ value: 'a', label: 'A' }]
    const select = { key: 's', label: 'S', type: 'select', default: 'a', options } as const
    expect(settingValue(select, 'gone')).toBe('a')
  })

  it('rejects manifests a plugin cannot use', () => {
    expect(() => parseManifest('{')).toThrow('not valid JSON')
    expect(parse({ id: 'Bad Id' })).toThrow('"id" may only use')
    expect(parse({ version: '1.0' })).toThrow('"version" must look like 1.0.0')
    expect(parse({ name: '' })).toThrow('manifest.json needs "name"')
    expect(parse({ permissions: ['fs:all'] })).toThrow('Unknown permission: fs:all')
    expect(parse({ permissions: ['toString'] })).toThrow('Unknown permission: toString')
    expect(parse({ contributes: { modes: [{ id: 'chat', label: 'Chat' }] } })).toThrow(
      'Invalid mode id: chat',
    )
    expect(
      parse({ contributes: { settings: [{ key: 'x', label: 'X', type: 'select', options: [] }] } }),
    ).toThrow('Setting x has an invalid type')
    expect(parse({ main: 'main.ts' })).toThrow('"main" must be a .js file')
  })
})
