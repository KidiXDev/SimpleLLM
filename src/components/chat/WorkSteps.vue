<script setup lang="ts">
import type { WorkStep } from '@/lib/steps'

import ChainOfThought from './ChainOfThought.vue'
import ToolTrace from './ToolTrace.vue'

defineProps<{ steps: WorkStep[]; streaming: boolean; lastId: string | undefined }>()
</script>

<template>
  <div class="flex flex-col gap-3">
    <template v-for="step in steps" :key="step.id">
      <ToolTrace
        v-if="step.kind === 'tool'"
        :step="step.tool"
        :running="streaming && step.tool.result === undefined"
      />
      <ChainOfThought v-else :text="step.text" :running="step.id === lastId" />
    </template>
  </div>
</template>
