import type {
  ModeInfo,
  PluginManifest,
  PluginPermission,
  SettingSpec,
  SettingValue,
} from '@plugins/sdk'

const HOST_API_VERSION = '1.3.0'

export const PERMISSION_LABELS: Record<PluginPermission, string> = {
  model: 'Use models',
  'chats:read': 'Read chats',
  'chats:write': 'Create, change and delete chats',
  'library:read': 'Read prompts, personas, projects, workspaces and characters',
  'library:write': 'Change prompts, personas, projects, workspaces and characters',
  'workspace:read': 'Read files',
  'workspace:write': 'Edit files',
  'process:exec': 'Run commands',
  web: 'Web access',
}

type Version = [number, number, number]

function parseVersion(v: string): Version | null {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(v)
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null
}

const compare = (a: Version, b: Version) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]

/** Supports `*`, `1.2.3`, `>=1.2.3`, `~1.2.3` and `^1.2.3`, as npm reads them. */
export function satisfies(version: string, range: string): boolean {
  const v = parseVersion(version)
  const r = range.trim()
  if (!v) return false
  if (r === '*') return true
  const m = /^(\^|~|>=)?(\d+\.\d+\.\d+)$/.exec(r)
  const base = m?.[2] ? parseVersion(m[2]) : null
  if (!m || !base) return false
  const cmp = compare(v, base)
  if (m[1] === '>=') return cmp >= 0
  if (!m[1]) return cmp === 0
  if (cmp < 0) return false
  if (m[1] === '~') return v[0] === base[0] && v[1] === base[1]
  if (base[0] > 0) return v[0] === base[0]
  if (base[1] > 0) return v[0] === 0 && v[1] === base[1]
  return v[0] === 0 && v[1] === 0 && v[2] === base[2]
}

export const compatible = (manifest: PluginManifest) => satisfies(HOST_API_VERSION, manifest.host)

export const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

function text(raw: Record<string, unknown>, key: string, max: number, fallback?: string): string {
  const value = raw[key] ?? fallback
  if (typeof value !== 'string' || !value.trim()) throw new Error(`manifest.json needs "${key}"`)
  if (value.length > max) throw new Error(`"${key}" is longer than ${max} characters`)
  return value.trim()
}

function list(raw: Record<string, unknown>, key: string): Record<string, unknown>[] {
  const value = raw[key] ?? []
  if (!Array.isArray(value) || !value.every(isRecord)) {
    throw new Error(`"contributes.${key}" must be a list of objects`)
  }
  return value
}

const RESERVED_MODES = new Set(['chat', 'roleplay'])

function parseMode(raw: Record<string, unknown>): ModeInfo {
  const id = text(raw, 'id', 64)
  if (!/^[a-z0-9-]+$/.test(id) || RESERVED_MODES.has(id)) throw new Error(`Invalid mode id: ${id}`)
  return { id, label: text(raw, 'label', 24), folder: raw['folder'] === true }
}

const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/** The value a setting has for the plugin: the saved one if it is still valid, or the default. */
export function settingValue(spec: SettingSpec, value: unknown): SettingValue {
  if (spec.type === 'number') {
    return isNumber(value) ? Math.min(Math.max(value, spec.min), spec.max) : spec.default
  }
  if (spec.type === 'select') {
    return spec.options.find((o) => o.value === value)?.value ?? spec.default
  }
  return typeof value === typeof spec.default ? (value as SettingValue) : spec.default
}

function parseSetting(raw: Record<string, unknown>): SettingSpec {
  const key = text(raw, 'key', 64)
  const base = { key, label: text(raw, 'label', 60) }
  const { type, default: value, min, max, options } = raw
  if (type === 'number' && isNumber(value) && isNumber(min) && isNumber(max)) {
    if (min <= value && value <= max) return { ...base, type, default: value, min, max }
  }
  if (type === 'boolean' && typeof value === 'boolean') return { ...base, type, default: value }
  if (type === 'text' && typeof value === 'string') {
    return { ...base, type, default: value, ...(raw['multiline'] === true && { multiline: true }) }
  }
  if (type === 'select' && Array.isArray(options) && options.every(isRecord)) {
    const choices = options.map((o) => ({
      value: text(o, 'value', 64),
      label: text(o, 'label', 60),
    }))
    const chosen = choices.find((o) => o.value === value)
    if (chosen) return { ...base, type, default: chosen.value, options: choices }
  }
  throw new Error(`Setting ${key} has an invalid type, default or range`)
}

/** Validates a plugin's manifest.json. */
export function parseManifest(json: string): PluginManifest {
  let raw: unknown
  try {
    raw = JSON.parse(json)
  } catch {
    throw new Error('manifest.json is not valid JSON')
  }
  if (!isRecord(raw)) throw new Error('manifest.json must be an object')
  const id = text(raw, 'id', 64)
  if (!/^[a-z0-9][a-z0-9.-]*$/.test(id)) {
    throw new Error('"id" may only use lowercase letters, digits, dots and dashes')
  }
  const version = text(raw, 'version', 32)
  if (!parseVersion(version)) throw new Error('"version" must look like 1.0.0')
  const permissions = raw['permissions'] ?? []
  if (!Array.isArray(permissions)) throw new Error('"permissions" must be a list')
  for (const p of permissions) {
    if (typeof p !== 'string' || !Object.hasOwn(PERMISSION_LABELS, p)) {
      throw new Error(`Unknown permission: ${String(p)}`)
    }
  }
  const contributes = raw['contributes'] ?? {}
  if (!isRecord(contributes)) throw new Error('"contributes" must be an object')
  const main = text(raw, 'main', 200, 'main.js')
  if (!main.endsWith('.js')) throw new Error('"main" must be a .js file')
  return {
    id,
    name: text(raw, 'name', 60),
    description: typeof raw['description'] === 'string' ? raw['description'].slice(0, 300) : '',
    publisher: text(raw, 'publisher', 60, 'Local'),
    version,
    host: text(raw, 'host', 32),
    permissions: [...new Set(permissions as PluginPermission[])],
    main,
    contributes: {
      modes: list(contributes, 'modes').map(parseMode),
      settings: list(contributes, 'settings').map(parseSetting),
    },
  }
}
