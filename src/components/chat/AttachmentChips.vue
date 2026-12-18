<script setup lang="ts">
import { FileTextIcon, XIcon } from '@lucide/vue'

import {
  Attachment as AttachmentItem,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentMedia,
  AttachmentTitle,
} from '@/components/ui/attachment'
import type { Attachment } from '@/lib/types'

defineProps<{ files: Attachment[]; removable?: boolean }>()
const emit = defineEmits<{ remove: [index: number] }>()
</script>

<template>
  <AttachmentItem v-for="(file, i) in files" :key="i" size="sm">
    <AttachmentMedia v-if="'dataUrl' in file" variant="image">
      <img :src="file.dataUrl" :alt="file.name" />
    </AttachmentMedia>
    <AttachmentMedia v-else><FileTextIcon /></AttachmentMedia>
    <AttachmentContent><AttachmentTitle>{{ file.name }}</AttachmentTitle></AttachmentContent>
    <AttachmentActions v-if="removable">
      <AttachmentAction aria-label="Remove" @click="emit('remove', i)">
        <XIcon />
      </AttachmentAction>
    </AttachmentActions>
  </AttachmentItem>
</template>
