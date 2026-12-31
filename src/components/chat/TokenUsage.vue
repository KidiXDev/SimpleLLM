<script setup lang="ts">
import { computed } from 'vue'

import { formatTokens } from '@/lib/numbers'
import type { Usage } from '@/lib/types'
import { tokensPerSecond } from '@/lib/usage'

import TokenCount from './TokenCount.vue'

const props = defineProps<{ usage: Usage }>()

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
    <TokenCount direction="up" :value="usage.prompt" />
    <TokenCount direction="down" :value="usage.completion" />
    <span v-if="speed">{{ speed }}</span>
  </span>
</template>
