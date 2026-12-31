<script setup lang="ts">
import { BrainIcon } from '@lucide/vue'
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
import { useSettings } from '@/stores/settings'

defineProps<{ text: string; running: boolean }>()

const settings = useSettings()
const open = ref<boolean>()
</script>

<template>
  <Trace>
    <TraceCollapsible
      :open="open ?? settings.prefs.reasoningView !== 'normal'"
      @update:open="open = $event"
    >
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
