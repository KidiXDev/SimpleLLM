<script setup lang="ts">
import type { LineCounts } from '@/lib/types'

defineProps<{ counts: LineCounts | null }>()
</script>

<template>
  <span v-if="counts && counts.added !== null" class="shrink-0 font-mono text-xs tabular-nums">
    <span class="text-emerald-700 dark:text-emerald-400">+{{ counts.added }}</span>
    <span class="text-destructive"> -{{ counts.removed }}</span>
  </span>
</template>
