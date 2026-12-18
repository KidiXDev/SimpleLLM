<script setup lang="ts">
import { ArrowUpIcon, GlobeIcon, PaperclipIcon, SquareIcon } from '@lucide/vue'
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue'

import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
} from '@/components/ui/input-group'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { usePet } from '@/composables/usePet'
import { pickFiles, readAsDataUrl, readTextFile, TEXT_FILE_ACCEPT } from '@/lib/files'
import { reportError } from '@/lib/notify'
import type { Attachment, SavedPrompt } from '@/lib/types'
import { useSettings } from '@/stores/settings'

import AttachmentChips from './AttachmentChips.vue'

const props = withDefaults(
  defineProps<{
    running: boolean
    canSearch: boolean
    canAttachImages?: boolean
    placeholder?: string
    private?: boolean
  }>(),
  { canAttachImages: true },
)
const webSearch = defineModel<boolean>('webSearch', { default: false })
const emit = defineEmits<{ send: [text: string, attachments: Attachment[]]; stop: [] }>()

const { noteTyping } = usePet()
const settings = useSettings()
const text = ref('')
const attachments = ref<Attachment[]>([])
const textarea = useTemplateRef<{ $el: HTMLTextAreaElement }>('textarea')

const attachLabel = computed(() => (props.canAttachImages ? 'Attach files' : 'Attach text files'))

async function attach() {
  const accept = props.canAttachImages ? `image/*,${TEXT_FILE_ACCEPT}` : TEXT_FILE_ACCEPT
  for (const file of await pickFiles(accept, true)) {
    try {
      attachments.value.push(
        file.type.startsWith('image/')
          ? { name: file.name, dataUrl: await readAsDataUrl(file) }
          : { name: file.name, text: await readTextFile(file) },
      )
    } catch (e) {
      reportError(e)
    }
  }
}

const slashQuery = computed(() => /^\/(\S*)$/.exec(text.value)?.[1]?.toLowerCase())
const promptMatches = computed(() => {
  const q = slashQuery.value
  if (q === undefined) return []
  return settings.prompts.filter((p) => p.command.toLowerCase().includes(q))
})
const highlighted = ref(0)
watch(promptMatches, () => (highlighted.value = 0))

async function insertPrompt(prompt: SavedPrompt) {
  text.value = prompt.content
  await nextTick()
  const el = textarea.value?.$el
  if (!el) return
  el.focus()
  const placeholder = /\{\{[^}]*\}\}/.exec(prompt.content)
  if (placeholder)
    el.setSelectionRange(placeholder.index, placeholder.index + placeholder[0].length)
  else el.setSelectionRange(el.value.length, el.value.length)
}

function onPromptKey(event: KeyboardEvent): boolean {
  const count = promptMatches.value.length
  if (!count) return false
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    const step = event.key === 'ArrowDown' ? 1 : -1
    highlighted.value = (highlighted.value + step + count) % count
  } else if (event.key === 'Enter' || event.key === 'Tab') {
    const prompt = promptMatches.value[highlighted.value]
    if (prompt) insertPrompt(prompt).catch(reportError)
  } else if (event.key === 'Escape') {
    text.value = ''
  } else return false
  event.preventDefault()
  return true
}

function submit() {
  if (props.running) return
  const value = text.value.trim()
  if (!value && !attachments.value.length) return
  emit('send', value, attachments.value)
  text.value = ''
  attachments.value = []
}

function onKeydown(event: KeyboardEvent) {
  if (event.isComposing || onPromptKey(event)) return
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault()
    submit()
  }
}
</script>

<template>
  <InputGroup
    class="relative rounded-2xl border-primary/40 bg-card shadow-(--lift) has-disabled:bg-card has-disabled:opacity-100 dark:bg-card dark:has-disabled:bg-card"
    :class="props.private && 'border-dashed border-foreground/35'"
  >
    <div
      v-if="promptMatches.length"
      id="prompt-menu"
      role="listbox"
      aria-label="Prompts"
      class="absolute inset-x-0 bottom-full mb-2 flex max-h-64 flex-col gap-0.5 overflow-y-auto rounded-xl border bg-popover p-1 text-popover-foreground shadow-md"
    >
      <button
        v-for="(p, i) in promptMatches"
        :id="`prompt-${p.id}`"
        :key="p.id"
        type="button"
        role="option"
        :aria-selected="i === highlighted"
        class="flex min-w-0 flex-col items-start rounded-lg px-2.5 py-1.5 text-left text-sm aria-selected:bg-accent aria-selected:text-accent-foreground"
        @mousedown.prevent="insertPrompt(p).catch(reportError)"
        @mouseenter="highlighted = i"
      >
        <span class="font-medium">/{{ p.command }}</span>
        <span class="w-full truncate text-xs text-muted-foreground">{{ p.content }}</span>
      </button>
    </div>
    <InputGroupAddon v-if="attachments.length" align="block-start" class="flex-wrap gap-2">
      <AttachmentChips :files="attachments" removable @remove="attachments.splice($event, 1)" />
    </InputGroupAddon>
    <InputGroupTextarea
      ref="textarea"
      v-model="text"
      role="combobox"
      aria-controls="prompt-menu"
      :aria-expanded="promptMatches.length > 0"
      :aria-activedescendant="
        promptMatches[highlighted] ? `prompt-${promptMatches[highlighted]?.id}` : undefined
      "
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
            :aria-label="attachLabel"
            @click="attach().catch(reportError)"
          >
            <PaperclipIcon />
          </InputGroupButton>
        </TooltipTrigger>
        <TooltipContent>{{ attachLabel }}</TooltipContent>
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
      <slot name="controls" />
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
