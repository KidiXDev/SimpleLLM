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
import { usePet } from '@/composables/usePet'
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

const { noteTyping } = usePet()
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
    class="rounded-2xl border-primary/40 bg-card shadow-(--lift) has-disabled:bg-card has-disabled:opacity-100 dark:bg-card dark:has-disabled:bg-card"
    :class="props.private && 'border-dashed border-foreground/35'"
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
      class="max-h-60 min-h-14 px-4 pt-3.5 pb-1 text-[0.9375rem]"
      :placeholder="placeholder ?? 'Message'"
      @keydown="onKeydown"
      @input="noteTyping"
    />
    <InputGroupAddon align="block-end" class="gap-1 px-2.5 pb-2.5">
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
            variant="ghost"
            class="rounded-full aria-pressed:bg-primary/20 aria-pressed:text-foreground"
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
        class="press ml-auto size-11 rounded-full"
        size="icon-sm"
        variant="default"
        aria-label="Stop"
        @click="emit('stop')"
      >
        <SquareIcon class="fill-current" />
      </InputGroupButton>
      <InputGroupButton
        v-else
        class="press ml-auto size-11 rounded-full disabled:opacity-45"
        size="icon-sm"
        variant="default"
        aria-label="Send"
        :disabled="!text.trim() && !attachments.length"
        @click="submit"
      >
        <ArrowUpIcon class="size-5" />
      </InputGroupButton>
    </InputGroupAddon>
  </InputGroup>
</template>
