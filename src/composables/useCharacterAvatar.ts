import { ref, watch } from 'vue'

import { reportError } from '@/lib/notify'
import { getCharacterAvatar } from '@/stores/characters'

export function useCharacterAvatar(characterId: () => string | undefined) {
  const avatar = ref<string | null>(null)

  watch(
    characterId,
    async (id, _, onCleanup) => {
      let stale = false
      onCleanup(() => {
        stale = true
      })
      avatar.value = null
      if (!id) return
      try {
        const image = await getCharacterAvatar(id)
        if (!stale) avatar.value = image
      } catch (error) {
        if (!stale) reportError(error)
      }
    },
    { immediate: true },
  )

  return avatar
}
