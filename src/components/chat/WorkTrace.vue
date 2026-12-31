<script setup lang="ts">
import type { Component } from 'vue'

import Elapsed from '@/components/agent/Elapsed.vue'
import { Collapsible, CollapsibleContent } from '@/components/ui/collapsible'
import {
  Trace,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from '@/components/ui/trace'
import type { Usage } from '@/lib/types'

import TokenUsage from './TokenUsage.vue'

defineProps<{
  icon: Component
  title: string
  since: number | undefined
  before: number | undefined
  usage: Usage | undefined
}>()
const open = defineModel<boolean>('open', { required: true })
</script>

<template>
  <Collapsible v-model:open="open" class="flex flex-col gap-3">
    <Trace>
      <TraceCollapsibleTrigger>
        <TraceLine>
          <TraceIcon><component :is="icon" /></TraceIcon>
          <TraceTitle v-if="since">
            Working for <Elapsed :since="since" :before="before ?? 0" />
          </TraceTitle>
          <TraceTitle v-else>{{ title }}</TraceTitle>
          <TokenUsage v-if="usage" :usage="usage" />
        </TraceLine>
      </TraceCollapsibleTrigger>
    </Trace>
    <CollapsibleContent class="flex flex-col gap-3 border-l pl-4"><slot /></CollapsibleContent>
  </Collapsible>
</template>
