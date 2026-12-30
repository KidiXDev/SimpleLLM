import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'

import { createSessions, readJson, storageFile, storageKey } from '@/plugins/host/data'

import { execute, select } from './db'

const TABLES = [
  'providers',
  'characters',
  'personas',
  'workspaces',
  'projects',
  'project_files',
  'prompts',
  'conversations',
  'messages',
  'settings',
] as const

const BACKUP_FILE = 'simplellm-backup.json'

type Row = Record<string, unknown>

interface Backup {
  version: 1
  createdAt: number
  tables: Partial<Record<(typeof TABLES)[number] | 'presets', Row[]>>
}

const isObject = (v: unknown): v is Row => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Plugin chats and storage are in files, and are backed up in the form of database rows. */
async function sessionRows(chats: Row[]): Promise<Row[]> {
  const sessions = createSessions()
  const known = new Set(chats.map((c) => c['id']))
  const rows: Row[] = []
  for (const id of await sessions.ids()) {
    if (!known.has(id)) continue
    for (const [idx, m] of (await sessions.load(id)).entries()) {
      rows.push({ id: m.id, conversation_id: id, idx, data_json: JSON.stringify(m) })
    }
  }
  return rows
}

async function storageRows(): Promise<Row[]> {
  const rows: Row[] = []
  for (const { id } of await select<{ id: string }>('SELECT id FROM plugin_state')) {
    const values = await readJson(storageFile(id))
    if (Object.keys(values).length) {
      rows.push({ key: storageKey(id), value_json: JSON.stringify(values) })
    }
  }
  return rows
}

export async function createBackup(): Promise<Uint8Array> {
  const backup: Backup = { version: 1, createdAt: Date.now(), tables: {} }
  for (const table of TABLES) backup.tables[table] = await select<Row>(`SELECT * FROM ${table}`)
  const { conversations = [], messages = [], settings = [] } = backup.tables
  backup.tables.messages = [...(await sessionRows(conversations)), ...messages]
  backup.tables.settings = [...(await storageRows()), ...settings]
  return zipSync({ [BACKUP_FILE]: strToU8(JSON.stringify(backup)) })
}

function upsertSql(table: string, key: string, columns: string[]): string {
  const values = columns.map((_, i) => `$${i + 1}`).join(', ')
  const updates = columns.filter((c) => c !== key).map((c) => `${c} = excluded.${c}`)
  const onConflict = updates.length ? `DO UPDATE SET ${updates.join(', ')}` : 'DO NOTHING'
  return `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${values}) ON CONFLICT(${key}) ${onConflict}`
}

/** Merges a backup into the database: rows are added or overwritten by ID, nothing is deleted. */
export async function restoreBackup(bytes: Uint8Array): Promise<void> {
  const entry = unzipSync(bytes)[BACKUP_FILE]
  if (!entry) throw new Error('Not a SimpleLLM backup')
  const backup = JSON.parse(strFromU8(entry)) as unknown
  if (!isObject(backup) || backup['version'] !== 1 || !isObject(backup['tables'])) {
    throw new Error('Unsupported backup version')
  }
  const tables = backup['tables']
  for (const table of TABLES) {
    const rows = tables[table] ?? (table === 'workspaces' ? tables['presets'] : undefined)
    if (!Array.isArray(rows)) continue
    const known = (await select<{ name: string }>(`PRAGMA table_info(${table})`)).map((c) => c.name)
    const key = table === 'settings' ? 'key' : 'id'
    for (const row of rows) {
      if (!isObject(row)) continue
      const columns = known.filter((c) => c in row)
      if (!columns.includes(key)) continue
      await execute(
        upsertSql(table, key, columns),
        columns.map((c) => row[c]),
      )
    }
  }
}
