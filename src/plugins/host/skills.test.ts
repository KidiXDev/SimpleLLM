import { invoke } from '@tauri-apps/api/core'
import { describe, expect, it, vi } from 'vite-plus/test'

import { createSkill, loadSkills, parseFrontmatter } from './skills'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))

const header = (description: string) =>
  parseFrontmatter(`---\nname: x\ndescription: ${description}\n---\n\nbody: no`)

const file = (folder: string, description: string, extra = '') => ({
  name: 'review',
  folder,
  content: `---\r\ndescription: ${description}\r\n${extra}---\r\n`,
})

describe('skills', () => {
  it('reads plain, quoted and folded descriptions', () => {
    expect(header('Review code: fast')).toEqual({ name: 'x', description: 'Review code: fast' })
    expect(header('"Say \\"hi\\""')['description']).toBe('Say "hi"')
    expect(header("'It''s'")['description']).toBe("It's")
    expect(header('>-\n  First line\n  second line')['description']).toBe('First line second line')
    expect(parseFrontmatter('# No header')).toEqual({})
  })

  it("prefers the project's skill over one with the same name in the home folder or a plugin", async () => {
    vi.mocked(invoke).mockResolvedValueOnce([
      file('/work/.claude/skills/review', 'Ours', 'disable-model-invocation: true\r\n'),
      file('/home/.claude/skills/review', 'Mine'),
    ])
    const contributed = ['review', 'init'].map((name) =>
      createSkill(name, '', null, async (path) => `${name}: ${path}`),
    )
    const skills = await loadSkills(['/work'], true, contributed)
    expect(skills).toMatchObject([
      {
        name: 'review',
        folder: '/work/.claude/skills/review',
        description: 'Ours',
        automatic: false,
      },
      { name: 'init', folder: null },
    ])
    await expect(skills[1]?.read('SKILL.md')).resolves.toBe('init: SKILL.md')
  })
})
