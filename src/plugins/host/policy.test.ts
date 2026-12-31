import { describe, expect, it } from 'vite-plus/test'

import type { Permission } from '@/lib/types'

import {
  decide,
  isLooping,
  offered,
  validateArgs,
  type PermissionRequest,
  type RequestKind,
} from './policy'

const only = (kind: RequestKind, permission: Permission) =>
  decide(permission, [{ kind }], []).decision

describe('policy', () => {
  it('applies each permission mode to each kind of request', () => {
    const table: Record<RequestKind, [string, string, string]> = {
      read: ['allow', 'allow', 'allow'],
      sensitive: ['allow', 'ask', 'ask'],
      edit: ['allow', 'ask', 'deny'],
      bash: ['allow', 'ask', 'deny'],
      risky: ['ask', 'ask', 'deny'],
      outside: ['ask', 'ask', 'deny'],
      web: ['allow', 'ask', 'ask'],
      repeat: ['ask', 'ask', 'ask'],
    }
    for (const [kind, [auto, manual, plan]] of Object.entries(table) as [
      RequestKind,
      [string, string, string],
    ][]) {
      expect([only(kind, 'auto'), only(kind, 'manual'), only(kind, 'plan')], kind).toEqual([
        auto,
        manual,
        plan,
      ])
    }
  })

  it('takes the strictest decision and only offers "Always allow" when every ask has a rule', () => {
    const edit: PermissionRequest = { kind: 'edit', rule: 'edit' }
    const outside: PermissionRequest = { kind: 'outside', reason: 'Outside the folder' }
    expect(decide('manual', [edit], [])).toEqual({ decision: 'ask', reasons: [], always: ['edit'] })
    expect(decide('manual', [edit], ['edit']).decision).toBe('allow')
    expect(decide('manual', [edit, outside], ['edit'])).toEqual({
      decision: 'ask',
      reasons: ['Outside the folder'],
      always: null,
    })
    expect(decide('plan', [{ kind: 'read' }, edit], []).decision).toBe('deny')
    expect(decide('plan', [{ kind: 'bash' }], []).reasons[0]).toMatch(/read-only commands/)
    expect(decide('manual', [{ kind: 'bash', rule: null }], []).always).toBeNull()
  })

  it('hides only file-writing tools in plan mode', () => {
    expect(offered('plan', 'write')).toBe(false)
    expect(offered('plan', 'exec')).toBe(true)
    expect(offered('manual', 'write')).toBe(true)
  })

  it('validates model arguments against the tool schema', () => {
    const schema = {
      type: 'object' as const,
      properties: {
        path: { type: 'string' as const },
        depth: { type: 'integer' as const },
        mode: { type: 'string' as const, enum: ['a', 'b'] },
      },
      required: ['path'],
    }
    expect(validateArgs(schema, '{"path":"x","depth":2}')).toEqual({
      value: { path: 'x', depth: 2 },
    })
    expect(validateArgs(schema, '{oops')).toEqual({ error: 'Arguments are not valid JSON' })
    expect(validateArgs(schema, '[]')).toEqual({ error: 'Arguments must be a JSON object' })
    expect(validateArgs(schema, '{}')).toEqual({ error: 'Missing path' })
    expect(validateArgs(schema, '{"path":1}')).toEqual({ error: 'path must be of type string' })
    expect(validateArgs(schema, '{"path":"x","depth":1.5}')).toEqual({
      error: 'depth must be of type integer',
    })
    expect(validateArgs(schema, '{"path":"x","mode":"c"}')).toEqual({
      error: 'mode must be one of a, b',
    })
    const loose = { path: { type: ['string', 'null'] }, any: {}, all: true }
    const foreign = { type: 'object', properties: loose } as unknown as typeof schema
    expect(validateArgs(foreign, '{"path":"x","any":1,"all":2}')).toHaveProperty('value')
  })
})

describe('isLooping', () => {
  it('finds the same call, or the same few calls, made three times in a row', () => {
    expect(isLooping(['x', 'a', 'a', 'a'])).toBe(true)
    expect(isLooping(['x', 'a', 'b', 'a', 'b', 'a', 'b'])).toBe(true)
  })

  it('leaves work alone that comes back to the same call', () => {
    expect(isLooping(['a', 'a'])).toBe(false)
    expect(isLooping(['edit 1', 'test', 'edit 2', 'test', 'edit 3', 'test'])).toBe(false)
  })
})
