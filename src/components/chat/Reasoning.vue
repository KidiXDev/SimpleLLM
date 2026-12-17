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

defineProps<{ text: string; running: boolean }>()

const open = ref<boolean>()
</script>

<template>
  <Trace>
    <TraceCollapsible :open="open ?? running" @update:open="open = $event">
      <TraceCollapsibleTrigger>
        <TraceLine :status="running ? 'running' : undefined">
          <TraceIcon><BrainIcon /></TraceIcon>
          <TraceTitle>{{ running ? 'Thinking' : 'Thought' }}</TraceTitle>
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent class="whitespace-pre-wrap">{{ text }}</TraceCollapsibleContent>
    </TraceCollapsible>
  </Trace>
</template>
