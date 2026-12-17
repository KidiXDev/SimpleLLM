<script setup lang="ts">
import { BrainIcon, GlobeIcon } from '@lucide/vue'
import { computed, ref } from 'vue'

import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from '@/components/ui/trace'
import type { ToolStep } from '@/lib/types'

import ToolSteps from './ToolSteps.vue'

const props = defineProps<{
  text?: string | undefined
  steps?: ToolStep[] | undefined
  running: boolean
}>()

const open = ref<boolean>()
const toolCount = computed(() => props.steps?.length ?? 0)
const title = computed(() => {
  if (props.running)
    return props.steps?.some((s) => s.result === undefined) ? 'Searching' : 'Thinking'
  if (!toolCount.value) return 'Thought'
  const count = toolCount.value + (props.text ? 1 : 0)
  return `Researched in ${count} ${count === 1 ? 'step' : 'steps'}`
})
</script>

<template>
  <Trace>
    <TraceCollapsible :open="open ?? running" @update:open="open = $event">
      <TraceCollapsibleTrigger>
        <TraceLine :status="running ? 'running' : undefined">
          <TraceIcon>
            <GlobeIcon v-if="toolCount" />
            <BrainIcon v-else />
          </TraceIcon>
          <TraceTitle>{{ title }}</TraceTitle>
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent class="flex flex-col gap-3">
        <p v-if="text" class="whitespace-pre-wrap">{{ text }}</p>
        <ToolSteps v-if="toolCount && steps" :steps="steps" />
      </TraceCollapsibleContent>
    </TraceCollapsible>
  </Trace>
</template>
