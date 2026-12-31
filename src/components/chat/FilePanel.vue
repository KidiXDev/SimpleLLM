<script setup lang="ts">
import { CodeXmlIcon, DownloadIcon, TextWrapIcon } from '@lucide/vue'
import { computed, ref } from 'vue'

import SidePanel from '@/components/SidePanel.vue'
import { Button } from '@/components/ui/button'
import { CodeBlock, CodeBlockCopyButton } from '@/components/ui/code-block'
import { downloadFile } from '@/lib/exports'
import { fileExtension } from '@/lib/files'
import { reportError } from '@/lib/notify'
import type { CreatedFile } from '@/lib/tools'
import { useSettings } from '@/stores/settings'

import HighlightedCode from './HighlightedCode.vue'
import Markdown from './Markdown.vue'

const props = defineProps<{ file: CreatedFile }>()
const emit = defineEmits<{ close: [] }>()

const settings = useSettings()
const extension = computed(() => fileExtension(props.file.name)?.toLowerCase() ?? '')
const isMarkdown = computed(() => ['md', 'markdown'].includes(extension.value))
const showSource = ref(false)
const formatted = computed(() => isMarkdown.value && !showSource.value)
</script>

<template>
  <SidePanel :title="file.name" @close="emit('close')">
    <template #actions>
      <Button
        v-if="isMarkdown"
        size="icon-sm"
        variant="ghost"
        class="aria-pressed:bg-primary/20"
        aria-label="Source"
        title="Source"
        :aria-pressed="showSource"
        @click="showSource = !showSource"
      >
        <CodeXmlIcon />
      </Button>
      <Button
        v-if="!formatted"
        size="icon-sm"
        variant="ghost"
        class="aria-pressed:bg-primary/20"
        aria-label="Word wrap"
        title="Word wrap"
        :aria-pressed="settings.prefs.wrapFiles"
        @click="settings.savePrefs({ wrapFiles: !settings.prefs.wrapFiles }).catch(reportError)"
      >
        <TextWrapIcon />
      </Button>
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
    <div v-if="formatted" class="min-h-0 flex-1 overflow-y-auto border-t p-4 select-text">
      <Markdown :value="file.content" />
    </div>
    <CodeBlock v-else class="min-h-0 flex-1 rounded-none border-x-0 border-b-0 select-text">
      <HighlightedCode
        :code="file.content"
        :language="extension"
        :wrap="settings.prefs.wrapFiles"
        line-numbers
      />
    </CodeBlock>
  </SidePanel>
</template>
