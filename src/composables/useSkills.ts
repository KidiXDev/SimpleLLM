import { computedAsync } from '@vueuse/core'

import type { Skill } from '@/plugins/host/skills'
import { usePlugins } from '@/stores/plugins'

/** Skills a chat in this mode can use in these folders, or none while `folders` returns null. */
export function useSkills(mode: () => string | undefined, folders: () => string[] | null) {
  const plugins = usePlugins()
  return computedAsync<Skill[]>(
    async () => {
      const [id, roots] = [mode(), folders()]
      return id && roots ? plugins.skillsFor(id, roots) : []
    },
    [],
    { onError: (e) => console.warn('Could not load skills', e) },
  )
}
