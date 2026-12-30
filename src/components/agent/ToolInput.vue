<script setup lang="ts">
import { computed } from 'vue'

import {
  CodeBlock,
  CodeBlockContent,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle,
} from '@/components/ui/code-block'
import type { ToolItem } from '@/lib/types'

import { fileDiff, parseArgs } from './toolInfo'

const props = defineProps<{ item: ToolItem }>()

const args = computed(() => parseArgs(props.item.args))
const str = (key: string) => {
  const v = args.value[key]
  return typeof v === 'string' ? v : ''
}
const diff = computed(() => fileDiff(props.item))
</script>

<template>
  <CodeBlock v-if="diff" size="sm">
    <CodeBlockHeader>
      <CodeBlockTitle>
        {{ str('path') }}{{ args['replace_all'] === true ? ' · all matches' : '' }}
      </CodeBlockTitle>
    </CodeBlockHeader>
    <CodeBlockContent wrap class="max-h-72">
      <CodeBlockLine
        v-for="(line, i) in diff"
        :key="i"
        :variant="line.change === 'same' ? 'default' : line.change"
        >{{ line.text }}</CodeBlockLine
      >
    </CodeBlockContent>
  </CodeBlock>
  <CodeBlock v-else size="sm">
    <CodeBlockHeader v-if="str('folder')">
      <CodeBlockTitle>{{ str('folder') }}</CodeBlockTitle>
    </CodeBlockHeader>
    <CodeBlockContent wrap class="max-h-48">{{
      str('command') || str('url') || str('path') || item.args
    }}</CodeBlockContent>
  </CodeBlock>
</template>
