import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test'

import { localTime } from '@/plugins/example'
import { definePlugin } from '@/plugins/sdk'

import { usePlugins } from './plugins'

vi.mock('@/lib/db', () => ({
  execute: vi.fn(async () => {}),
  select: vi.fn(async () => []),
  getSetting: vi.fn(async (_key: string, fallback: unknown) => fallback),
  setSetting: vi.fn(async () => {}),
}))

describe('plugin registry', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('registers contributions on enable and removes them on disable', async () => {
    const plugins = usePlugins()
    expect(Object.keys(plugins.commands)).toEqual([])
    await plugins.setEnabled('simplellm.agent', true)
    await plugins.setEnabled('simplellm.example', true)
    expect(Object.keys(plugins.commands).toSorted()).toEqual([
      'simplellm.agent:new-chat',
      'simplellm.example:show-time',
    ])
    expect(plugins.tools['current_time']?.pluginId).toBe('simplellm.example')

    await plugins.setEnabled('simplellm.example', false)
    expect(Object.keys(plugins.commands)).toEqual(['simplellm.agent:new-chat'])
    expect(plugins.tools['current_time']).toBeUndefined()
    expect(plugins.tools['read_file']).toBeDefined()
  })

  it('refuses a plugin that takes a name another plugin owns', async () => {
    const plugins = usePlugins()
    const clash = definePlugin({
      manifest: {
        id: 'test.clash',
        name: 'Clash',
        description: '',
        publisher: 'test',
        version: '1.0.0',
        host: '^1.0.0',
        permissions: [],
        contributes: {},
      },
      activate(ctx) {
        ctx.commands.register({ id: 'ok', label: 'Ok', run: async () => {} })
        ctx.tools.register({
          name: 'read_file',
          description: '',
          effect: 'none',
          parameters: { type: 'object', properties: {} },
          run: async () => '',
        })
      },
    })
    plugins.plugins.push(clash)
    await expect(plugins.setEnabled('test.clash', true)).rejects.toThrow(
      'read_file is already registered by host',
    )
    expect(plugins.enabled['test.clash']).toBeFalsy()
    expect(plugins.commands['test.clash:ok']).toBeUndefined()
    expect(plugins.tools['read_file']?.pluginId).toBe('host')
  })

  it('formats the example plugin time with its offset', () => {
    expect(localTime(new Date(2026, 0, 2, 3, 4, 5))).toMatch(
      /^2026-01-02 03:04:05 \S+ \(UTC[+-]\d\d:\d\d\)$/,
    )
  })
})
