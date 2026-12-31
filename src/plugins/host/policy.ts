import type { Effect, JsonSchema, Permission, PluginPermission } from '@plugins/sdk'

import { isRecord } from './manifest'

type Decision = 'allow' | 'ask' | 'deny'

export type RequestKind =
  | 'read'
  | 'sensitive'
  | 'edit'
  | 'bash'
  | 'risky'
  | 'outside'
  | 'web'
  | 'repeat'

export interface PermissionRequest {
  kind: RequestKind
  rule?: string | null
  reason?: string
}

export const REQUIRED_PERMISSION: Record<Effect, PluginPermission | null> = {
  none: null,
  read: 'workspace:read',
  write: 'workspace:write',
  exec: 'process:exec',
  network: 'web',
}

const TABLE: Record<RequestKind, Record<Permission, Decision>> = {
  read: { auto: 'allow', manual: 'allow', plan: 'allow' },
  sensitive: { auto: 'allow', manual: 'ask', plan: 'ask' },
  edit: { auto: 'allow', manual: 'ask', plan: 'deny' },
  bash: { auto: 'allow', manual: 'ask', plan: 'deny' },
  risky: { auto: 'ask', manual: 'ask', plan: 'deny' },
  outside: { auto: 'ask', manual: 'ask', plan: 'deny' },
  web: { auto: 'allow', manual: 'ask', plan: 'ask' },
  repeat: { auto: 'ask', manual: 'ask', plan: 'ask' },
}

const DENIED: Partial<Record<RequestKind, string>> = {
  edit: 'Plan mode cannot change files',
  bash: 'Plan mode only runs read-only commands such as ls, cat, grep and git log',
  risky: 'Plan mode cannot run this command',
  outside: 'Plan mode cannot touch paths outside the folder',
}

const RANK: Record<Decision, number> = { allow: 0, ask: 1, deny: 2 }

export const offered = (permission: Permission, effect: Effect) =>
  permission !== 'plan' || effect !== 'write'

export interface Verdict {
  decision: Decision
  reasons: string[]
  always: string[] | null
}

export function decide(
  permission: Permission,
  requests: PermissionRequest[],
  rules: readonly string[],
): Verdict {
  let decision: Decision = 'allow'
  const asking: PermissionRequest[] = []
  const denied: PermissionRequest[] = []
  for (const r of requests) {
    let d = TABLE[r.kind][permission]
    if (d === 'ask' && r.rule && rules.includes(r.rule)) d = 'allow'
    if (d === 'ask') asking.push(r)
    if (d === 'deny') denied.push(r)
    if (RANK[d] > RANK[decision]) decision = d
  }
  if (decision === 'deny') {
    const reasons = denied.map((r) => DENIED[r.kind] ?? r.reason ?? 'Not allowed')
    return { decision, reasons: [...new Set(reasons)], always: null }
  }
  const reasons = asking.flatMap((r) => (r.reason ? [r.reason] : []))
  const always = asking.every((r) => r.rule) ? asking.map((r) => r.rule ?? '') : null
  return { decision, reasons: [...new Set(reasons)], always }
}

const LOOP_ROUNDS = 3
const MAX_LOOP_LENGTH = 5

/** Whether the latest calls are the same one, or the same few in turn, made several times. */
export function isLooping(calls: readonly string[]): boolean {
  for (let length = 1; length <= MAX_LOOP_LENGTH; length++) {
    const recent = calls.slice(-length * LOOP_ROUNDS)
    if (recent.length < length * LOOP_ROUNDS) return false
    if (recent.every((call, i) => call === recent[i % length])) return true
  }
  return false
}

const TYPE_CHECKS: Record<JsonSchema['properties'][string]['type'], (v: unknown) => boolean> = {
  string: (v) => typeof v === 'string',
  number: (v) => typeof v === 'number' && Number.isFinite(v),
  integer: (v) => Number.isInteger(v),
  boolean: (v) => typeof v === 'boolean',
  array: Array.isArray,
  object: isRecord,
}

export function validateArgs(
  schema: JsonSchema,
  raw: string,
): { value: Record<string, unknown> } | { error: string } {
  let value: unknown
  try {
    value = raw.trim() ? JSON.parse(raw) : {}
  } catch {
    return { error: 'Arguments are not valid JSON' }
  }
  if (!isRecord(value)) return { error: 'Arguments must be a JSON object' }
  for (const key of schema.required ?? []) {
    if (value[key] === undefined || value[key] === null) return { error: `Missing ${key}` }
  }
  for (const [key, prop] of Object.entries(schema.properties)) {
    const v = value[key]
    if (v === undefined || v === null || !isRecord(prop)) continue
    // Schemas of MCP servers can have a list of types, or none.
    if (Object.hasOwn(TYPE_CHECKS, prop.type) && !TYPE_CHECKS[prop.type](v))
      return { error: `${key} must be of type ${prop.type}` }
    if (prop.enum && !prop.enum.includes(v as string)) {
      return { error: `${key} must be one of ${prop.enum.join(', ')}` }
    }
  }
  return { value }
}
