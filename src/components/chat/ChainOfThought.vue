<script setup lang="ts">
import { BrainIcon } from '@lucide/vue'
import { watchDebounced } from '@vueuse/core'
import { ref } from 'vue'

import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from '@/components/ui/trace'

const OPEN_DELAY = 500

const props = defineProps<{ text: string; running: boolean }>()

const open = ref<boolean>()
const lasting = ref(false)
watchDebounced(
  () => props.running,
  (running) => (lasting.value = running),
  { debounce: OPEN_DELAY, immediate: true },
)
</script>

<template>
  <Trace>
    <TraceCollapsible :open="open ?? lasting" @update:open="open = $event">
      <TraceCollapsibleTrigger>
        <TraceLine :status="running ? 'running' : undefined">
          <TraceIcon><BrainIcon /></TraceIcon>
          <TraceTitle>{{ running ? 'Thinking' : 'Thought' }}</TraceTitle>
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent>
        <p class="whitespace-pre-wrap">{{ text.trim() }}</p>
      </TraceCollapsibleContent>
    </TraceCollapsible>
  </Trace>
</template>
