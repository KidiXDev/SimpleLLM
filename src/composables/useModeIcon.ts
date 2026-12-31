import { BotIcon, CodeXmlIcon } from '@lucide/vue'

import { usePlugins } from '@/stores/plugins'

export function useModeIcon() {
  const plugins = usePlugins()
  return (mode = '') => (plugins.modeInfo(mode)?.folder ? CodeXmlIcon : BotIcon)
}
