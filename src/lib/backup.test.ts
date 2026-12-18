import { strToU8, zipSync } from 'fflate'
import { describe, expect, it, vi } from 'vite-plus/test'

import { createBackup, restoreBackup } from './backup'
import { execute, select } from './db'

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
})
