<script setup lang="ts">
import type { ElementNode } from 'comark'
import { textContent } from 'comark/utils'
import { computed } from 'vue'

import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockTitle,
} from '@/components/ui/code-block'

import HighlightedCode from './HighlightedCode.vue'

const props = defineProps<{ __node?: ElementNode; language?: string; filename?: string }>()

const code = computed(() => (props.__node ? textContent(props.__node) : ''))
</script>

<template>
  <CodeBlock class="my-3">
    <CodeBlockHeader>
      <CodeBlockTitle>{{ filename || language || 'text' }}</CodeBlockTitle>
      <CodeBlockActions>
        <CodeBlockCopyButton :value="code" />
      </CodeBlockActions>
    </CodeBlockHeader>
    <HighlightedCode :code="code" :language="language ?? ''" />
  </CodeBlock>
</template>
