<script setup lang="ts">
import { useIntervalFn, useNow } from '@vueuse/core'

import { formatDuration } from '@/lib/duration'

defineProps<{ since: number; before: number }>()
const now = useNow({ scheduler: (tick) => useIntervalFn(tick, 1000) })
</script>

<template>
  <span class="tabular-nums">{{ formatDuration(before + now.getTime() - since) }}</span>
</template>
