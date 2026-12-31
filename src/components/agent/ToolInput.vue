<script setup lang="ts">
import { computed } from 'vue'

import {
  CodeBlock,
  CodeBlockContent,
  CodeBlockHeader,
  CodeBlockTitle,
} from '@/components/ui/code-block'
import type { ToolItem } from '@/lib/types'

import DiffLines from './DiffLines.vue'
import { fileDiff, isKnownTool, parseArgs } from './toolInfo'

const props = defineProps<{ item: ToolItem }>()

const args = computed(() => parseArgs(props.item.args))
const str = (key: string) => {
  const v = args.value[key]
  return typeof v === 'string' ? v : ''
}
const summary = computed(() =>
  isKnownTool(props.item.name) ? str('command') || str('url') || str('path') : '',
)
const diff = computed(() => fileDiff(props.item))
</script>

<template>
  <CodeBlock v-if="diff" size="sm">
    <CodeBlockHeader>
      <CodeBlockTitle>
        {{ str('path') }}{{ args['replace_all'] === true ? ' · all matches' : '' }}
      </CodeBlockTitle>
    </CodeBlockHeader>
    <DiffLines :lines="diff" class="max-h-72" />
  </CodeBlock>
  <CodeBlock v-else size="sm">
    <CodeBlockHeader v-if="str('folder')">
      <CodeBlockTitle>{{ str('folder') }}</CodeBlockTitle>
    </CodeBlockHeader>
    <CodeBlockContent wrap class="max-h-48">{{ summary || item.args }}</CodeBlockContent>
  </CodeBlock>
</template>
