<script setup lang="ts">
import {
  CircleAlertIcon,
  DramaIcon,
  GhostIcon,
  LoaderCircleIcon,
  MessageSquareIcon,
} from '@lucide/vue'
import { computed } from 'vue'

import { useModeIcon } from '@/composables/useModeIcon'
import { activeVariant, type Conversation } from '@/lib/types'
import { useChats } from '@/stores/chats'

const props = defineProps<{ conversation: Conversation }>()

const chats = useChats()
const modeIcon = useModeIcon()
const running = computed(() => chats.isRunning(props.conversation.id))
const needsApproval = computed(() => {
  const reply = running.value && chats.messages[props.conversation.id]?.at(-1)
  return (
    !!reply &&
    !!activeVariant(reply).run?.items.some((i) => i.type === 'tool' && i.status === 'awaiting')
  )
})
</script>

<template>
  <CircleAlertIcon v-if="needsApproval" class="text-destructive" aria-label="Needs approval" />
  <LoaderCircleIcon v-else-if="running" class="animate-spin" aria-label="Running" />
  <GhostIcon v-else-if="conversation.private" />
  <DramaIcon v-else-if="conversation.mode === 'roleplay'" />
  <component :is="modeIcon(conversation.agent.mode)" v-else-if="conversation.agent" />
  <MessageSquareIcon v-else />
</template>
