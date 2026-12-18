import type { PluginManifest, PluginPermission } from '@/plugins/sdk'

const HOST_API_VERSION = '1.0.0'

const PERMISSIONS = new Set<unknown>([
  'model',
  'workspace:read',
  'workspace:write',
  'process:exec',
  'web',
  'chats:read',
] satisfies PluginPermission[])

export const PERMISSION_LABELS: Record<PluginPermission, string> = {
  model: 'Use models',
  'workspace:read': 'Read files',
  'workspace:write': 'Edit files',
  'process:exec': 'Run commands',
  web: 'Web access',
  'chats:read': 'Read chats',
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

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

function text(raw: Record<string, unknown>, key: string, max: number, fallback?: string): string {
  const value = raw[key] ?? fallback
  if (typeof value !== 'string' || !value.trim()) throw new Error(`manifest.json needs "${key}"`)
  if (value.length > max) throw new Error(`"${key}" is longer than ${max} characters`)
  return value.trim()
}

/** Validates a local plugin's manifest.json. Local plugins cannot add modes or settings yet. */
export function parseManifest(json: string): PluginManifest & { main: string } {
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
    if (!PERMISSIONS.has(p)) throw new Error(`Unknown permission: ${String(p)}`)
  }
  const contributes = raw['contributes'] ?? {}
  if (!isRecord(contributes)) throw new Error('"contributes" must be an object')
  if (Object.keys(contributes).length) {
    throw new Error('Local plugins cannot contribute modes or settings yet')
  }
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
    contributes: {},
  }
}
