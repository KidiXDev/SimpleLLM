<script setup lang="ts">
import { ArrowDownIcon, ArrowUpIcon } from '@lucide/vue'
import { computed } from 'vue'

import { formatTokens } from '@/lib/numbers'
import type { Usage } from '@/lib/types'
import { tokensPerSecond } from '@/lib/usage'

const props = defineProps<{ usage: Usage }>()

const compact = new Intl.NumberFormat(undefined, { notation: 'compact' })
const speed = computed(() => {
  const rate = tokensPerSecond(props.usage)
  return rate ? `${formatTokens(rate)} tok/s` : undefined
})
const label = computed(() =>
  [
    `${props.usage.prompt.toLocaleString()} tokens in`,
    `${props.usage.completion.toLocaleString()} tokens out`,
    ...(speed.value ? [speed.value] : []),
  ].join(', '),
)
</script>

<template>
  <span
    role="img"
    :aria-label="label"
    :title="label"
    class="inline-flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground tabular-nums"
  >
    <span class="inline-flex items-center gap-0.5"
      ><ArrowUpIcon class="size-3" />{{ compact.format(usage.prompt) }}</span
    >
    <span class="inline-flex items-center gap-0.5"
      ><ArrowDownIcon class="size-3" />{{ compact.format(usage.completion) }}</span
    >
    <span v-if="speed">{{ speed }}</span>
  </span>
</template>
