<script setup lang="ts">
import {
  CodeBlockContent,
  CodeBlockLine,
  CodeBlockToken,
  useHighlightedCode,
} from '@/components/ui/code-block'

const props = defineProps<{ code: string; language: string }>()

const lines = useHighlightedCode(
  () => props.code,
  () => props.language,
)
</script>

<template>
  <CodeBlockContent>
    <CodeBlockLine v-for="(line, i) in lines" :key="i">
      <CodeBlockToken v-for="(token, j) in line" :key="j" :token="token" />
    </CodeBlockLine>
  </CodeBlockContent>
</template>
