<script setup lang="ts">
import type { ElementNode } from 'comark'
import { textContent } from 'comark/utils'
import { computed } from 'vue'

import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle,
  CodeBlockToken,
  useHighlightedCode,
} from '@/components/ui/code-block'

const props = defineProps<{ __node?: ElementNode; language?: string; filename?: string }>()

const code = computed(() => (props.__node ? textContent(props.__node) : ''))
const lines = useHighlightedCode(code, () => props.language ?? '')
</script>

<template>
  <CodeBlock class="my-3">
    <CodeBlockHeader>
      <CodeBlockTitle>{{ filename || language || 'text' }}</CodeBlockTitle>
      <CodeBlockActions>
        <CodeBlockCopyButton :value="code" />
      </CodeBlockActions>
    </CodeBlockHeader>
    <CodeBlockContent>
      <CodeBlockLine v-for="(line, i) in lines" :key="i">
        <CodeBlockToken v-for="(token, j) in line" :key="j" :token="token" />
      </CodeBlockLine>
    </CodeBlockContent>
  </CodeBlock>
</template>
