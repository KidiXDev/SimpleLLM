<script setup lang="ts">
import { DownloadIcon } from '@lucide/vue'
import { computed } from 'vue'

import SidePanel from '@/components/SidePanel.vue'
import { Button } from '@/components/ui/button'
import { CodeBlock, CodeBlockCopyButton } from '@/components/ui/code-block'
import { downloadFile } from '@/lib/exports'
import { fileExtension } from '@/lib/files'
import { reportError } from '@/lib/notify'
import type { CreatedFile } from '@/lib/tools'

import HighlightedCode from './HighlightedCode.vue'
import Markdown from './Markdown.vue'

const props = defineProps<{ file: CreatedFile }>()
const emit = defineEmits<{ close: [] }>()

const extension = computed(() => fileExtension(props.file.name)?.toLowerCase() ?? '')
</script>

<template>
  <SidePanel :title="file.name" @close="emit('close')">
    <template #actions>
      <CodeBlockCopyButton :value="file.content" size="icon-sm" />
      <Button
        size="icon-sm"
        variant="ghost"
        aria-label="Download"
        @click="downloadFile(file).catch(reportError)"
      >
        <DownloadIcon />
      </Button>
    </template>
    <div
      v-if="extension === 'md' || extension === 'markdown'"
      class="min-h-0 flex-1 overflow-y-auto border-t p-4 select-text"
    >
      <Markdown :value="file.content" />
    </div>
    <CodeBlock v-else class="min-h-0 flex-1 rounded-none border-x-0 border-b-0 select-text">
      <HighlightedCode :code="file.content" :language="extension" />
    </CodeBlock>
  </SidePanel>
</template>
