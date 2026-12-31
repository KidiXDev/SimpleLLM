<script setup lang="ts">
import { CodeBlockContent, CodeBlockLine } from '@/components/ui/code-block'
import type { DiffLine } from '@/plugins/host/changes'

defineProps<{ lines: DiffLine[] }>()
</script>

<template>
  <CodeBlockContent wrap>
    <CodeBlockLine
      v-for="(line, i) in lines"
      :key="i"
      :variant="line.change === 'same' ? 'default' : line.change"
      :class="
        line.change === 'added' &&
        'bg-emerald-500/10 after:text-emerald-700 dark:after:text-emerald-400'
      "
      >{{ line.text }}</CodeBlockLine
    >
  </CodeBlockContent>
</template>
