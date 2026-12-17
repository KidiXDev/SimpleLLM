import Database from '@tauri-apps/plugin-sql'

let db: Promise<Database> | undefined

const getDb = () => (db ??= Database.load('sqlite:simplellm.db'))

export async function select<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await getDb()).select<T[]>(sql, params)
}

export async function execute(sql: string, params: unknown[] = []): Promise<void> {
  await (await getDb()).execute(sql, params)
}

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const [row] = await select<{ value_json: string }>(
    'SELECT value_json FROM settings WHERE key = $1',
    [key],
  )
  return row ? (JSON.parse(row.value_json) as T) : fallback
}

export async function setSetting(key: string, value: unknown): Promise<void> {
  await execute(
    'INSERT INTO settings (key, value_json) VALUES ($1, $2) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json',
    [key, JSON.stringify(value)],
  )
}
