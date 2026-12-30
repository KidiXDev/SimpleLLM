import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it, vi } from 'vite-plus/test'

import { pluginData, pluginFiles } from '@/plugins/host/testData'

import { createBackup, restoreBackup } from './backup'
import { execute, select } from './db'

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(async (cmd: string, args: object) => pluginData(cmd, args)),
}))
vi.mock('./db', () => ({
  execute: vi.fn(async () => {}),
  select: vi.fn(async (sql: string) => {
    if (sql.startsWith('PRAGMA')) return [{ name: 'id' }, { name: 'name' }, { name: 'key' }]
    return sql.includes('personas') ? [{ id: 'p1', name: 'Lee' }] : []
  }),
}))

describe('backup', () => {
  it('round-trips rows and ignores unknown columns', async () => {
    const bytes = await createBackup()
    vi.mocked(execute).mockClear()
    await restoreBackup(bytes)
    expect(execute).toHaveBeenCalledExactlyOnceWith(
      'INSERT INTO personas (id, name) VALUES ($1, $2) ON CONFLICT(id) DO UPDATE SET name = excluded.name',
      ['p1', 'Lee'],
    )

    vi.mocked(execute).mockClear()
    const hostile = {
      version: 1,
      tables: { personas: [{ id: 'x', 'name) VALUES (1); DROP TABLE personas; --': 1 }] },
    }
    await restoreBackup(zipSync({ 'simplellm-backup.json': strToU8(JSON.stringify(hostile)) }))
    expect(execute).toHaveBeenCalledExactlyOnceWith(
      'INSERT INTO personas (id) VALUES ($1) ON CONFLICT(id) DO NOTHING',
      ['x'],
    )
    expect(select).toHaveBeenCalled()
  })

  it('restores presets from old backups as workspaces', async () => {
    vi.mocked(execute).mockClear()
    const old = { version: 1, tables: { presets: [{ id: 'w1', name: 'Coder' }] } }
    await restoreBackup(zipSync({ 'simplellm-backup.json': strToU8(JSON.stringify(old)) }))
    expect(execute).toHaveBeenCalledExactlyOnceWith(
      'INSERT INTO workspaces (id, name) VALUES ($1, $2) ON CONFLICT(id) DO UPDATE SET name = excluded.name',
      ['w1', 'Coder'],
    )
  })

  it('rejects other archives', async () => {
    await expect(restoreBackup(zipSync({ 'a.txt': strToU8('hi') }))).rejects.toThrow(
      'Not a SimpleLLM backup',
    )
  })

  it('includes plugin chats and storage, which are in files', async () => {
    pluginFiles.set('p/sessions/c1.jsonl', '{"id":"m1"}\n{"id":"m2"}\n')
    pluginFiles.set('p/sessions/gone.jsonl', '{"id":"m3"}\n')
    pluginFiles.set('p/storage.json', '{"a":1}')
    vi.mocked(select).mockImplementation(async (sql: string) => {
      if (sql.includes('FROM conversations')) return [{ id: 'c1' }]
      return sql.includes('FROM plugin_state') ? [{ id: 'p' }] : []
    })
    const file = unzipSync(await createBackup())['simplellm-backup.json'] ?? new Uint8Array()
    const { tables } = JSON.parse(strFromU8(file)) as { tables: Record<string, unknown> }
    expect(tables['messages']).toEqual([
      { id: 'm1', conversation_id: 'c1', idx: 0, data_json: '{"id":"m1"}' },
      { id: 'm2', conversation_id: 'c1', idx: 1, data_json: '{"id":"m2"}' },
    ])
    expect(tables['settings']).toEqual([{ key: 'plugin:p', value_json: '{"a":1}' }])
  })
})
