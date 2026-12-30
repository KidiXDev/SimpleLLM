import type { SkillInfo } from '@plugins/sdk'
import { invoke } from '@tauri-apps/api/core'

import { readText } from './tools'

export interface Skill extends SkillInfo {
  /** Absolute path, or null for a skill bundled with the app. */
  folder: string | null
  /** Reads a file of the skill by its path in the skill's folder. */
  read(file: string): Promise<string>
}

export interface SkillFile {
  name: string
  folder: string
  content: string
}

const FRONTMATTER = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---/

function unquote(value: string): string {
  const quoted = /^(["'])([\s\S]*)\1$/.exec(value)
  if (!quoted) return value
  const [, quote, text = ''] = quoted
  return quote === '"' ? text.replace(/\\(["\\])/g, '$1') : text.replace(/''/g, "'")
}

/** Top-level text values of a YAML header, including folded and block ones, joined to one line. */
export function parseFrontmatter(content: string): Record<string, string> {
  const fields: Record<string, string> = {}
  let key = ''
  for (const line of (FRONTMATTER.exec(content)?.[1] ?? '').split(/\r?\n/)) {
    const field = /^([\w-]+):\s*(.*)$/.exec(line)
    if (field) {
      key = field[1] ?? ''
      fields[key] = (field[2] ?? '').replace(/^[>|][+-]?\d*$/, '').trim()
    } else if (key && /^\s+\S/.test(line)) {
      fields[key] = `${fields[key] ?? ''} ${line.trim()}`.trim()
    }
  }
  return Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, unquote(v)]))
}

export function createSkill(
  name: string,
  content: string,
  folder: string | null,
  read: Skill['read'] = async (file) => (await readText(folder ?? '', file)).content,
): Skill {
  const header = parseFrontmatter(content)
  return {
    name,
    folder,
    description: header['description'] ?? '',
    automatic: header['disable-model-invocation'] !== 'true',
    read,
  }
}

export const fromFile = (file: SkillFile) => createSkill(file.name, file.content, file.folder)

/** Keeps the first skill with each name. */
export function uniqueSkills(all: readonly Skill[]): Skill[] {
  const skills = new Map<string, Skill>()
  for (const skill of all) if (!skills.has(skill.name)) skills.set(skill.name, skill)
  return [...skills.values()]
}

/**
 * Skills in the given folders, then those in the home folder, then those of plugins. The first one
 * with a name wins, so a user can replace a plugin's skill.
 */
export async function loadSkills(
  roots: readonly string[],
  home: boolean,
  contributed: readonly Skill[],
): Promise<Skill[]> {
  const files = await invoke<SkillFile[] | null>('skill_files', { roots, home })
  return uniqueSkills([...(files ?? []).map(fromFile), ...contributed])
}
