import { describe, expect, it } from 'vite-plus/test'

import { createWorkspace, withFolder, withPrimary } from './folders'

const at = (paths: string[], path: string) => {
  const found = createWorkspace(paths).locate(path)
  return [found.folder.path, found.path]
}

describe('workspace folders', () => {
  it('keeps paths relative to a single folder', () => {
    expect(at(['/work'], './src//a.ts')).toEqual(['/work', 'src/a.ts'])
    expect(at(['/work/'], '/work/src/a.ts')).toEqual(['/work/', 'src/a.ts'])
    expect(at(['C:\\work'], 'C:\\work\\src\\a.ts')).toEqual(['C:\\work', 'src/a.ts'])
    expect(at(['/work'], '/work')).toEqual(['/work', '.'])
    expect(at(['/work'], 'src/')).toEqual(['/work', 'src'])
  })

  it('finds the folder a path starts with when there are several', () => {
    const paths = ['/work/app', '/work/api', '/old/api']
    expect(createWorkspace(paths).folders.map((f) => f.name)).toEqual(['app', 'api', 'api-2'])
    expect(at(paths, 'api/src/a.ts')).toEqual(['/work/api', 'src/a.ts'])
    expect(at(paths, 'api-2/a.ts')).toEqual(['/old/api', 'a.ts'])
    expect(at(paths, '/work/app/a.ts')).toEqual(['/work/app', 'a.ts'])
    expect(at(paths, 'app')).toEqual(['/work/app', '.'])
  })

  it('looks in the primary folder for paths without a folder name', () => {
    const paths = withPrimary(['/work/app', '/work/api', '/work/web'], '/work/api')
    expect(paths).toEqual(['/work/api', '/work/app', '/work/web'])
    expect(createWorkspace(paths).root).toBe('/work/api')
    expect(at(paths, 'src/a.ts')).toEqual(['/work/api', 'src/a.ts'])
    expect(at(paths, './app/a.ts')).toEqual(['/work/app', 'a.ts'])
    for (const path of ['../app/a.ts', '/etc/passwd', 'src/../../x']) {
      expect(() => at(paths, path)).toThrow('Start the path with a folder: api/, app/, web/')
    }
  })

  it('shows paths the way they are looked up', () => {
    const one = createWorkspace(['/work'])
    const two = createWorkspace(['/work/app', '/work/api'])
    expect(one.show(one.byName(''), 'a.ts')).toBe('a.ts')
    expect(two.show(two.byName('api'), 'a.ts')).toBe('api/a.ts')
    expect(two.show(two.byName('api'), '.')).toBe('api')
    expect(() => two.byName('web')).toThrow('Unknown folder: web')
  })

  it('applies a glob to one named folder or to all of them', () => {
    const { match } = createWorkspace(['/work/app', '/work/api'])
    expect(match('api/**/*.ts')).toEqual([
      { folder: { name: 'api', path: '/work/api' }, pattern: '**/*.ts' },
    ])
    expect(match('**/*.ts').map((m) => m.pattern)).toEqual(['**/*.ts', '**/*.ts'])
  })

  it('reaches the scratchpad by its absolute path only', () => {
    const pad = 'C:\\Temp\\chat\\scratchpad'
    for (const paths of [['C:\\work'], ['C:\\work', 'C:\\api'], ['C:\\Temp']]) {
      const { folders, scratchpad, locate, match, show } = createWorkspace(paths, pad)
      expect(folders).toHaveLength(paths.length)
      const found = locate(`${pad}\\out\\a.txt`)
      expect(found).toEqual({ folder: scratchpad, path: 'out/a.txt' })
      expect(show(found.folder, found.path)).toBe('C:/Temp/chat/scratchpad/out/a.txt')
      expect(locate('scratchpad/a.txt').folder).toEqual(folders[0])
      expect(match(`${pad}\\*.txt`)).toEqual([{ folder: scratchpad, pattern: '*.txt' }])
      expect(match('*.txt')).toHaveLength(paths.length)
    }
  })

  it('refuses project folders that contain each other', () => {
    expect(withFolder(['/work/app'], '/work/api')).toEqual(['/work/app', '/work/api'])
    expect(() => withFolder(['/work/app'], '/work/app')).toThrow('overlaps')
    expect(() => withFolder(['/work/app'], '/work/app/src')).toThrow('overlaps')
    expect(() => withFolder(['/work/app'], '/work')).toThrow('overlaps')
  })
})
