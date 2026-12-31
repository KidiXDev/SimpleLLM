<script setup lang="ts">
import { ArrowDownIcon, ArrowUpIcon } from '@lucide/vue'
import {
  refThrottled,
  TransitionPresets,
  usePreferredReducedMotion,
  useTransition,
} from '@vueuse/core'
import { computed } from 'vue'

import { formatTokens } from '@/lib/numbers'

const COUNT_INTERVAL = 120

const props = defineProps<{ direction: 'up' | 'down'; value: number }>()

const motion = usePreferredReducedMotion()
const reduced = computed(() => motion.value === 'reduce')
const count = useTransition(() => props.value, {
  duration: 700,
  easing: TransitionPresets.easeOutExpo,
  disabled: reduced,
})
const shown = refThrottled(count, COUNT_INTERVAL)
</script>

<template>
  <span class="inline-flex items-center gap-0.5 tabular-nums">
    <component :is="direction === 'up' ? ArrowUpIcon : ArrowDownIcon" class="size-3" />{{
      formatTokens(Math.round(shown))
    }}
  </span>
</template>
