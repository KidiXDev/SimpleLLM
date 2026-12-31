<script setup lang="ts">
import { DownloadIcon, FileTextIcon } from '@lucide/vue'
import { computed } from 'vue'

import {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentDescription,
  AttachmentMedia,
  AttachmentTitle,
  AttachmentTrigger,
} from '@/components/ui/attachment'
import { Spinner } from '@/components/ui/spinner'
import { downloadFile } from '@/lib/exports'
import { reportError } from '@/lib/notify'
import { formatTokens } from '@/lib/numbers'
import { parseCreatedFile, pendingFileName, type CreatedFile } from '@/lib/tools'
import type { ToolStep } from '@/lib/types'

const props = defineProps<{ tool: ToolStep }>()
const emit = defineEmits<{ open: [file: CreatedFile] }>()

const file = computed(() =>
  props.tool.result === undefined ? null : parseCreatedFile(props.tool.args),
)
</script>

<template>
  <Attachment class="w-full max-w-sm" :state="file ? 'done' : 'processing'" :aria-busy="!file">
    <AttachmentMedia><FileTextIcon v-if="file" /><Spinner v-else /></AttachmentMedia>
    <AttachmentContent>
      <AttachmentTitle>{{ file?.name ?? pendingFileName(tool.args) ?? 'File' }}</AttachmentTitle>
      <AttachmentDescription v-if="!file" class="tabular-nums">
        Writing, {{ formatTokens(tool.args.length) }} characters
      </AttachmentDescription>
    </AttachmentContent>
    <template v-if="file">
      <AttachmentActions class="pr-2.5">
        <AttachmentAction
          size="sm"
          variant="secondary"
          @click="downloadFile(file).catch(reportError)"
        >
          <DownloadIcon /> Download
        </AttachmentAction>
      </AttachmentActions>
      <AttachmentTrigger
        class="cursor-pointer rounded-xl focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        :aria-label="`Open ${file.name}`"
        @click="emit('open', file)"
      />
    </template>
  </Attachment>
</template>
