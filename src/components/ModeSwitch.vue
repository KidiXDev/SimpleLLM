<script setup lang="ts">
import { MessageSquareIcon } from '@lucide/vue'
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import IconSwitch from '@/components/IconSwitch.vue'
import { useModeIcon } from '@/composables/useModeIcon'
import { reportError } from '@/lib/notify'
import { useChats } from '@/stores/chats'
import { usePlugins } from '@/stores/plugins'

const chats = useChats()
const plugins = usePlugins()
const route = useRoute()
const router = useRouter()
const modeIcon = useModeIcon()

const conversation = computed(() => chats.byId(String(route.params['id'] ?? '')))
const mode = computed(() => {
  if (conversation.value) return conversation.value.agent?.mode ?? 'chat'
  return route.path === '/' ? 'chat' : ''
})
const options = computed(() => [
  { value: 'chat', label: 'Chat', icon: MessageSquareIcon },
  ...plugins.activeModes.map((m) => ({ value: m.id, label: m.label, icon: modeIcon(m.id) })),
])

/** Changes the mode of an empty chat, or starts a new one. */
async function setMode(next: string) {
  const c = conversation.value
  if (c && c.mode !== 'roleplay' && chats.messages[c.id]?.length === 0) {
    if (next === 'chat') return chats.update(c, { mode: 'chat', agent: null })
    const agent = {
      mode: next,
      root: c.agent?.root ?? '',
      permission: plugins.defaultPermission(next),
    }
    return chats.update(c, { mode: 'agent', agent })
  }
  await router.push(next === 'chat' ? '/' : `/c/${chats.create({ mode: next }).id}`)
}
</script>

<template>
  <IconSwitch
    v-if="options.length > 1 || conversation?.agent"
    :model-value="mode"
    :options="options"
    label="Mode"
    @update:model-value="setMode($event).catch(reportError)"
  />
</template>
