import { computedAsync, useWindowFocus } from '@vueuse/core'

import type { Skill } from '@/plugins/host/skills'
import { usePlugins } from '@/stores/plugins'

/**
 * Skills a chat in this mode can use in these folders, or none while `folders` returns null. They
 * are read again when the window gets the focus, as skills are often edited in another app.
 */
export function useSkills(mode: () => string | undefined, folders: () => string[] | null) {
  const plugins = usePlugins()
  const focused = useWindowFocus()
  return computedAsync<Skill[]>(
    async () => {
      const [id, roots] = [mode(), folders(), focused.value]
      return id && roots ? plugins.skillsFor(id, roots) : []
    },
    [],
    { onError: (e) => console.warn('Could not load skills', e) },
  )
}
