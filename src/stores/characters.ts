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
  avatar: string | null
}

export const useCharacters = defineStore('characters', () => {
  const characters = ref<Character[]>([])

  const byId = (id: string | null) => characters.value.find((c) => c.id === id)

  async function load() {
    const rows = await select<{ id: string; card_json: string; avatar: string | null }>(
      'SELECT id, card_json, avatar FROM characters ORDER BY name COLLATE NOCASE',
    )
    characters.value = rows.map((r) => ({
      id: r.id,
      card: normalizeCard(JSON.parse(r.card_json)),
      avatar: r.avatar,
    }))
  }

  async function save(character: Character) {
    await execute(
      `INSERT INTO characters (id, name, card_json, avatar, created_at) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT(id) DO UPDATE SET name = excluded.name, card_json = excluded.card_json,
         avatar = excluded.avatar`,
      [
        character.id,
        character.card.data.name,
        JSON.stringify(character.card),
        character.avatar,
        Date.now(),
      ],
    )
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
