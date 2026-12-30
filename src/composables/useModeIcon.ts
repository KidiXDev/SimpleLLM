import { BotIcon, CodeXmlIcon } from '@lucide/vue'

import { usePlugins } from '@/stores/plugins'

/** The icon of a plugin's mode: code for one that works in folders, like the Agent. */
export function useModeIcon() {
  const plugins = usePlugins()
  return (mode = '') => (plugins.modeInfo(mode)?.folder ? CodeXmlIcon : BotIcon)
}
