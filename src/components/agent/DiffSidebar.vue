<script setup lang="ts">
import { XIcon } from '@lucide/vue'
import { computed, ref, watch } from 'vue'

import { Button } from '@/components/ui/button'
import { sumCounts, type ChangedFile } from '@/plugins/host/changes'
import { reviewMessage } from '@/plugins/host/review'
import { useReviews } from '@/stores/reviews'

import DiffFile from './DiffFile.vue'
import type { DiffView } from './diffView'
import LineCounts from './LineCounts.vue'

const props = defineProps<{
  view: DiffView
  files: ChangedFile[] | undefined
  conversationId: string
  canSend: boolean
}>()
const emit = defineEmits<{ close: []; send: [text: string] }>()

const reviews = useReviews()
const comments = computed(() => reviews.of(props.conversationId).filter((c) => c.text))

function send() {
  const text = reviewMessage(comments.value)
  reviews.remove(
    props.conversationId,
    comments.value.map((c) => c.id),
  )
  emit('send', text)
}

const opened = ref<Record<string, boolean>>({})
watch(
  () => props.view,
  ({ file }) => {
    if (file) opened.value[file] = true
  },
  { immediate: true },
)
</script>

<template>
  <aside
    class="absolute inset-0 z-20 flex flex-col border-l bg-background lg:static lg:w-[clamp(24rem,50%,60rem)] lg:shrink-0"
    aria-label="Changes"
    @keydown.esc="emit('close')"
  >
    <div class="flex h-12 shrink-0 items-center gap-2 pr-3 pl-4">
      <h2 class="text-sm font-medium">{{ view.messageId ? 'Changes in this turn' : 'Changes' }}</h2>
      <LineCounts v-if="files?.length" :counts="sumCounts(files)" />
      <div class="ml-auto flex items-center gap-1">
        <Button v-if="comments.length" size="sm" :disabled="!canSend" @click="send">
          Send {{ comments.length }} {{ comments.length === 1 ? 'comment' : 'comments' }}
        </Button>
        <Button size="icon-sm" variant="ghost" aria-label="Close" @click="emit('close')">
          <XIcon />
        </Button>
      </div>
    </div>
    <ul v-if="files?.length" class="min-h-0 flex-1 overflow-y-auto border-t">
      <DiffFile
        v-for="file in files"
        :key="file.name"
        :file="file"
        :conversation-id="conversationId"
        :scope="view.messageId ?? ''"
        :open="opened[file.name] ?? false"
        @update:open="opened[file.name] = $event"
      />
    </ul>
    <p v-else-if="files" class="px-4 text-sm text-muted-foreground">No changes</p>
  </aside>
</template>
