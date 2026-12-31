import { computedAsync, useWindowFocus } from '@vueuse/core'

import type { Skill } from '@/plugins/host/skills'
import { usePlugins } from '@/stores/plugins'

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
