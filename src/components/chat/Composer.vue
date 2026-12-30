<script setup lang="ts">
import { ArrowUpIcon, GlobeIcon, PaperclipIcon, SquareIcon } from '@lucide/vue'
import { useResizeObserver, watchDebounced } from '@vueuse/core'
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
import type { Attachment } from '@/lib/types'
import { mention, openMention, splitReferences } from '@/plugins/host/references'
import { useSettings } from '@/stores/settings'

import AttachmentChips from './AttachmentChips.vue'

export interface SlashCommand {
  name: string
  detail: string
  text?: string
  run?: (input: string) => unknown
  /** Takes the rest of the message as its input, as in `/rename Trip`. */
  input?: boolean
  /** What the user chooses from, as in `/effort high`. */
  options?: { name: string; detail?: string; run: () => unknown }[]
}

const MAX_OPTIONS = 50

export interface MentionSource {
  find(query: string): Promise<string[]>
  image(path: string): Promise<File | null>
}

const props = withDefaults(
  defineProps<{
    running: boolean
    canSearch: boolean
    canAttachImages?: boolean
    placeholder?: string
    private?: boolean
    /** Entries of the `/` menu besides the user's prompts: they insert `text` or run. */
    commands?: SlashCommand[]
    /** Lets the user mention files with `@`. */
    files?: MentionSource | null
  }>(),
  { canAttachImages: true, commands: () => [], files: null },
)
const webSearch = defineModel<boolean>('webSearch', { default: false })
const emit = defineEmits<{ send: [text: string, attachments: Attachment[]]; stop: [] }>()

const { noteTyping } = usePet()
const settings = useSettings()
const text = ref('')
const attachments = ref<Attachment[]>([])
const textarea = useTemplateRef<{ $el: HTMLTextAreaElement }>('textarea')

const attachLabel = computed(() => (props.canAttachImages ? 'Attach files' : 'Attach text files'))

async function addFiles(files: Iterable<File>) {
  for (const file of files) {
    try {
      if (file.type.startsWith('image/') && !props.canAttachImages) {
        throw new Error('Images are off in this workspace')
      }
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

const attach = async () =>
  addFiles(
    await pickFiles(props.canAttachImages ? `image/*,${TEXT_FILE_ACCEPT}` : TEXT_FILE_ACCEPT, true),
  )

function onPaste(event: ClipboardEvent) {
  const files = [...(event.clipboardData?.files ?? [])]
  // Copied text can carry a picture of itself, as spreadsheet cells do.
  if (!files.length || event.clipboardData?.types.includes('text/plain')) return
  event.preventDefault()
  void addFiles(files)
}

/** Entries whose name contains the query: the same name first, then those that start with it. */
function search<T extends { name: string }>(entries: readonly T[], query: string): T[] {
  const q = query.toLowerCase()
  const rank = ({ name }: T) => {
    const at = name.toLowerCase().indexOf(q)
    return at === 0 ? Number(name.length > q.length) : 2
  }
  return entries
    .filter((e) => e.name.toLowerCase().includes(q))
    .toSorted((a, b) => rank(a) - rank(b))
}

const slashItems = computed<MenuItem[]>(() => {
  const [, name, space, value = ''] = /^\/(\S*)(\s+)?(.*)$/.exec(text.value) ?? []
  if (name === undefined) return []
  if (space) {
    const options = props.commands.find((c) => c.name === name)?.options ?? []
    return search(options, value)
      .slice(0, MAX_OPTIONS)
      .map((o) => ({ label: o.name, detail: o.detail, pick: () => runAndClear(o.run) }))
  }
  return search(
    [
      ...props.commands,
      ...settings.prompts.map((p) => ({ name: p.command, detail: p.content, text: p.content })),
    ],
    name,
  ).map((c) => ({ label: `/${c.name}`, detail: c.detail, pick: () => pickCommand(c) }))
})

const caret = ref(0)
const dismissed = ref(false)
const typed = computed(() =>
  props.files && !dismissed.value ? openMention(text.value.slice(0, caret.value)) : null,
)
const paths = ref<string[]>([])
/** Paths seen in search results, so that only mentions of real files are colored. */
const known = ref(new Set<string>())
watchDebounced(
  () => typed.value?.query,
  async (query) => {
    const found = query === undefined ? [] : await props.files?.find(query).catch(() => [])
    for (const path of found ?? []) known.value.add(path)
    if (typed.value?.query === query) paths.value = found ?? []
  },
  { debounce: 80 },
)
const mentionItems = computed<MenuItem[]>(() =>
  typed.value ? paths.value.map((path) => ({ label: path, pick: () => pickPath(path) })) : [],
)

interface MenuItem {
  label: string
  detail?: string | undefined
  pick: () => unknown
}
const matches = computed(() => (slashItems.value.length ? slashItems.value : mentionItems.value))
const highlighted = ref(0)
watch(matches, () => (highlighted.value = 0))
watch(
  highlighted,
  (i) => document.querySelector(`#composer-option-${i}`)?.scrollIntoView({ block: 'nearest' }),
  { flush: 'post' },
)

const INPUT_CLASS = 'max-h-60 min-h-14 px-4 pt-3.5 pb-1 text-[0.9375rem]'
const PART_CLASS = {
  command: 'text-emerald-700 dark:text-emerald-400',
  mention: 'text-sky-700 dark:text-sky-400',
}

const parts = computed(() =>
  splitReferences(text.value, {
    command: (name, leading) =>
      props.commands.some((c) => c.name === name && (leading || c.text !== undefined)),
    path: (path) => !!props.files && (known.value.has(path) || known.value.has(`${path}/`)),
  }),
)
const composing = ref(false)
/** A textarea has one color, so a copy of its text on top shows the colored parts. */
const colored = computed(() => !composing.value && parts.value.some((p) => p.kind))
const overlay = useTemplateRef<HTMLElement>('overlay')

function alignOverlay() {
  const input = textarea.value?.$el
  if (!input || !overlay.value) return
  overlay.value.style.width = `${input.clientWidth}px`
  overlay.value.scrollTop = input.scrollTop
}
watch([parts, colored], alignOverlay, { flush: 'post' })
useResizeObserver(() => textarea.value?.$el, alignOverlay)

async function runAndClear(run: (() => unknown) | undefined) {
  text.value = ''
  await run?.()
}

function pickCommand({ name, text: content, input, options, run }: SlashCommand) {
  if (content !== undefined) return insert(content)
  if (input || options) return insert(`/${name} `)
  return runAndClear(() => run?.(''))
}

async function pickPath(path: string) {
  if (!typed.value) return
  const before = `${text.value.slice(0, typed.value.start)}${mention(path)} `
  text.value = before + text.value.slice(caret.value).trimStart()
  await nextTick()
  textarea.value?.$el.setSelectionRange(before.length, before.length)
  trackCaret()
  const image = props.canAttachImages ? await props.files?.image(path) : null
  if (image) await addFiles([image])
}

const pick = (item: MenuItem | undefined) =>
  void Promise.resolve()
    .then(() => item?.pick())
    .catch(reportError)

function trackCaret() {
  caret.value = textarea.value?.$el.selectionStart ?? 0
}

function onInput() {
  dismissed.value = false
  trackCaret()
  noteTyping()
}

async function insert(content: string) {
  text.value = content
  await nextTick()
  const el = textarea.value?.$el
  if (!el) return
  el.focus()
  const placeholder = /\{\{[^}]*\}\}/.exec(content)
  if (placeholder)
    el.setSelectionRange(placeholder.index, placeholder.index + placeholder[0].length)
  else el.setSelectionRange(el.value.length, el.value.length)
}

function onMenuKey(event: KeyboardEvent): boolean {
  const count = matches.value.length
  if (!count) return false
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    const step = event.key === 'ArrowDown' ? 1 : -1
    highlighted.value = (highlighted.value + step + count) % count
  } else if (event.key === 'Enter' || event.key === 'Tab') {
    pick(matches.value[highlighted.value])
  } else if (event.key === 'Escape') {
    if (slashItems.value.length) text.value = ''
    else dismissed.value = true
  } else return false
  event.preventDefault()
  return true
}

/** Runs a command written before the message, as in `/plan add tests`, and returns the rest. */
async function runLeading(value: string): Promise<string> {
  const [, name, rest = ''] = /^\/(\S+)(?:\s+([\s\S]+))?$/.exec(value) ?? []
  const command = props.commands.find((c) => c.text === undefined && c.name === name)
  if (!command) return value
  if (command.options) {
    const [, choice = '', message = ''] = /^(\S*)\s*([\s\S]*)$/.exec(rest) ?? []
    const option = command.options.find((o) => o.name === choice)
    if (!option) throw new Error(choice ? `Unknown ${name}: ${choice}` : `/${name} needs a value`)
    await option.run()
    return message
  }
  await command.run?.(rest)
  return command.input ? '' : rest
}

async function submit() {
  if (props.running) return
  const written = text.value.trim()
  const value = await runLeading(written)
  if (!value && (written || !attachments.value.length)) {
    text.value = ''
    return
  }
  emit('send', value, attachments.value)
  text.value = ''
  attachments.value = []
}

function onKeydown(event: KeyboardEvent) {
  if (event.isComposing || onMenuKey(event)) return
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault()
    submit().catch(reportError)
  }
}
</script>

<template>
  <InputGroup
    class="relative rounded-2xl border-primary/40 bg-card shadow-(--lift) has-disabled:bg-card has-disabled:opacity-100 dark:bg-card dark:has-disabled:bg-card"
    :class="props.private && 'border-dashed border-foreground/35'"
  >
    <div
      v-if="matches.length"
      id="composer-menu"
      role="listbox"
      :aria-label="slashItems.length ? 'Commands' : 'Files'"
      class="absolute inset-x-0 bottom-full z-20 mb-2 flex max-h-64 flex-col gap-0.5 overflow-y-auto rounded-xl border bg-popover p-1 text-popover-foreground shadow-md"
    >
      <button
        v-for="(m, i) in matches"
        :id="`composer-option-${i}`"
        :key="i"
        type="button"
        role="option"
        :aria-selected="i === highlighted"
        class="flex min-w-0 flex-col items-start rounded-lg px-2.5 py-1.5 text-left text-sm aria-selected:bg-accent aria-selected:text-accent-foreground"
        @mousedown.prevent="pick(m)"
        @mouseenter="highlighted = i"
      >
        <span class="w-full truncate font-medium">{{ m.label }}</span>
        <span v-if="m.detail" class="w-full truncate text-xs text-muted-foreground">{{
          m.detail
        }}</span>
      </button>
    </div>
    <InputGroupAddon v-if="attachments.length" align="block-start" class="flex-wrap gap-2">
      <AttachmentChips :files="attachments" removable @remove="attachments.splice($event, 1)" />
    </InputGroupAddon>
    <div class="relative w-full">
      <InputGroupTextarea
        ref="textarea"
        v-model="text"
        role="combobox"
        aria-controls="composer-menu"
        :aria-expanded="matches.length > 0"
        :aria-activedescendant="matches.length ? `composer-option-${highlighted}` : undefined"
        :class="[INPUT_CLASS, colored && 'text-transparent caret-foreground']"
        :placeholder="placeholder ?? 'Message'"
        @keydown="onKeydown"
        @input="onInput"
        @keyup="trackCaret"
        @click="trackCaret"
        @paste="onPaste"
        @scroll="alignOverlay"
        @compositionstart="composing = true"
        @compositionend="composing = false"
      />
      <div
        v-if="colored"
        ref="overlay"
        aria-hidden="true"
        class="pointer-events-none absolute inset-y-0 left-0 overflow-hidden wrap-break-word whitespace-pre-wrap md:text-sm"
        :class="INPUT_CLASS"
      >
        <span v-for="(part, i) in parts" :key="i" :class="part.kind && PART_CLASS[part.kind]">{{
          part.text
        }}</span>&#8203;
      </div>
    </div>
    <InputGroupAddon align="block-end" class="gap-1 px-2.5 pb-2.5">
      <div class="flex min-w-0 flex-1 flex-wrap items-center gap-1">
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
              :aria-pressed="canSearch && webSearch"
              @click="webSearch = !webSearch"
            >
              <GlobeIcon /> Search
            </InputGroupButton>
          </TooltipTrigger>
          <TooltipContent>{{
            canSearch ? 'Web search' : 'Set up web search in Settings'
          }}</TooltipContent>
        </Tooltip>
        <slot name="controls" />
      </div>
      <InputGroupButton
        v-if="running"
        class="press size-11 rounded-full"
        size="icon-sm"
        variant="default"
        aria-label="Stop"
        @click="emit('stop')"
      >
        <SquareIcon class="fill-current" />
      </InputGroupButton>
      <InputGroupButton
        v-else
        class="press size-11 rounded-full disabled:opacity-45"
        size="icon-sm"
        variant="default"
        aria-label="Send"
        :disabled="!text.trim() && !attachments.length"
        @click="submit().catch(reportError)"
      >
        <ArrowUpIcon class="size-5" />
      </InputGroupButton>
    </InputGroupAddon>
  </InputGroup>
</template>
