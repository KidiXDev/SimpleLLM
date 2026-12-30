import { PuzzleIcon } from '@lucide/vue'

import type { Action } from '@/lib/actions'
import type { Conversation } from '@/lib/types'
import { usePlugins } from '@/stores/plugins'

/** Menu items for the commands plugins add to the chat or message menu. */
export function usePluginActions() {
  const plugins = usePlugins()
  return (menu: 'chat' | 'message', conversation: Conversation, messageId?: string): Action[] =>
    plugins.menuCommands(menu).map(({ key, label }, i) => ({
      label,
      icon: PuzzleIcon,
      separated: i === 0,
      run: () => plugins.runCommand(key, { conversation, messageId }),
    }))
}
