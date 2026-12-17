<script setup lang="ts">
import { ArrowUpIcon, GlobeIcon, PaperclipIcon, SquareIcon, XIcon } from '@lucide/vue'
import { useFileDialog } from '@vueuse/core'
import { ref } from 'vue'

import {
  Attachment as AttachmentItem,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentMedia,
  AttachmentTitle,
} from '@/components/ui/attachment'
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
} from '@/components/ui/input-group'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { readAsDataUrl } from '@/lib/files'
import type { Attachment } from '@/lib/types'

const props = defineProps<{
  running: boolean
  canSearch: boolean
  placeholder?: string
  private?: boolean
}>()
const webSearch = defineModel<boolean>('webSearch', { default: false })
const emit = defineEmits<{ send: [text: string, attachments: Attachment[]]; stop: [] }>()

const text = ref('')
const attachments = ref<Attachment[]>([])

const { open: pickImages, onChange } = useFileDialog({ accept: 'image/*', multiple: true })
onChange(async (files) => {
  for (const file of files ?? []) {
    attachments.value.push({ name: file.name, dataUrl: await readAsDataUrl(file) })
  }
})

function submit() {
  if (props.running) return
  const value = text.value.trim()
  if (!value && !attachments.value.length) return
  emit('send', value, attachments.value)
  text.value = ''
  attachments.value = []
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault()
    submit()
  }
}
</script>

<template>
  <InputGroup
    class="bg-background shadow-sm"
    :class="props.private && 'border-dashed border-violet-500/60'"
  >
    <InputGroupAddon v-if="attachments.length" align="block-start" class="flex-wrap gap-2">
      <AttachmentItem v-for="(file, i) in attachments" :key="i" size="sm">
        <AttachmentMedia variant="image"
          ><img :src="file.dataUrl" :alt="file.name"
        /></AttachmentMedia>
        <AttachmentContent><AttachmentTitle>{{ file.name }}</AttachmentTitle></AttachmentContent>
        <AttachmentActions>
          <AttachmentAction aria-label="Remove" @click="attachments.splice(i, 1)">
            <XIcon />
          </AttachmentAction>
        </AttachmentActions>
      </AttachmentItem>
    </InputGroupAddon>
    <InputGroupTextarea
      v-model="text"
      class="max-h-60 min-h-16 p-3"
      :placeholder="placeholder ?? 'Message'"
      @keydown="onKeydown"
    />
    <InputGroupAddon align="block-end" class="gap-1">
      <Tooltip>
        <TooltipTrigger as-child>
          <InputGroupButton
            size="icon-sm"
            variant="ghost"
            aria-label="Attach images"
            @click="pickImages()"
          >
            <PaperclipIcon />
          </InputGroupButton>
        </TooltipTrigger>
        <TooltipContent>Attach images</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger as-child>
          <InputGroupButton
            size="sm"
            :variant="webSearch ? 'secondary' : 'ghost'"
            :disabled="!canSearch"
            :aria-pressed="webSearch"
            @click="webSearch = !webSearch"
          >
            <GlobeIcon /> Search
          </InputGroupButton>
        </TooltipTrigger>
        <TooltipContent>{{
          canSearch ? 'Web search' : 'Add a Firecrawl key in Settings'
        }}</TooltipContent>
      </Tooltip>
      <InputGroupButton
        v-if="running"
        class="ml-auto rounded-full"
        size="icon-sm"
        variant="default"
        aria-label="Stop"
        @click="emit('stop')"
      >
        <SquareIcon class="fill-current" />
      </InputGroupButton>
      <InputGroupButton
        v-else
        class="ml-auto rounded-full"
        size="icon-sm"
        variant="default"
        aria-label="Send"
        :disabled="!text.trim() && !attachments.length"
        @click="submit"
      >
        <ArrowUpIcon />
      </InputGroupButton>
    </InputGroupAddon>
  </InputGroup>
</template>
