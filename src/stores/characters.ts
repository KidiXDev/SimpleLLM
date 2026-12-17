import { defineStore } from 'pinia'
import { ref } from 'vue'

import { type CardV3, normalizeCard } from '@/lib/cards/card'
import { parseCardFile } from '@/lib/cards/io'
import { execute, select } from '@/lib/db'
import { errorText } from '@/lib/notify'
import { newId, upsert } from '@/lib/types'

export interface Character {
  id: string
  card: CardV3
}

export async function getCharacterAvatar(id: string): Promise<string | null> {
  const [row] = await select<{ avatar: string | null }>(
    'SELECT avatar FROM characters WHERE id = $1',
    [id],
  )
  return row?.avatar ?? null
}

export const useCharacters = defineStore('characters', () => {
  const characters = ref<Character[]>([])

  const byId = (id: string | null) => characters.value.find((c) => c.id === id)

  async function load() {
    const rows = await select<{ id: string; card_json: string }>(
      'SELECT id, card_json FROM characters ORDER BY name COLLATE NOCASE',
    )
    characters.value = rows.map((r) => ({
      id: r.id,
      card: normalizeCard(JSON.parse(r.card_json)),
    }))
  }

  async function save({ id, card, avatar }: Character & { avatar: string | null }) {
    await execute(
      `INSERT INTO characters (id, name, card_json, avatar, created_at) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT(id) DO UPDATE SET name = excluded.name, card_json = excluded.card_json,
         avatar = excluded.avatar`,
      [id, card.data.name, JSON.stringify(card), avatar, Date.now()],
    )
    const character = { id, card }
    upsert(characters.value, character)
    return character
  }

  /** Returns the names of files that failed, with their errors. */
  async function importFiles(files: File[]): Promise<string[]> {
    const errors: string[] = []
    for (const file of files) {
      try {
        const parsed = parseCardFile(file.name, new Uint8Array(await file.arrayBuffer()))
        await save({ id: newId(), ...parsed })
      } catch (e) {
        errors.push(`${file.name}: ${errorText(e)}`)
      }
    }
    return errors
  }

  async function remove(id: string) {
    await execute('DELETE FROM characters WHERE id = $1', [id])
    characters.value = characters.value.filter((c) => c.id !== id)
  }

  return { characters, byId, load, save, importFiles, remove }
})
