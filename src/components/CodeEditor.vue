<script setup lang="ts">
import { File } from '@pierre/diffs'
import { Editor } from '@pierre/diffs/edit'
import { useColorMode, useDebounceFn } from '@vueuse/core'
import { onBeforeUnmount, onMounted, shallowRef, useTemplateRef, watch } from 'vue'

import { jsonProblem, type JsonProblem } from '@/lib/json'

const props = defineProps<{ modelValue: string; label: string; language: 'json' }>()
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()

const PROBLEM_DELAY = 500

const { state: theme } = useColorMode()
const host = useTemplateRef<HTMLElement>('host')
const problem = shallowRef<JsonProblem | null>(null)
let saved = props.modelValue
let leaving = false

const themeType = () => (theme.value === 'dark' ? 'dark' : 'light')
const source = () => ({ name: props.label, contents: props.modelValue, lang: props.language })

const file = new File({
  theme: { light: 'github-light', dark: 'github-dark' },
  themeType: themeType(),
  disableFileHeader: true,
})
const editor = new Editor('file', {
  onAttach: check,
  onChange: useDebounceFn(check, PROBLEM_DELAY),
  onBlur: save,
})

function check() {
  if (!editor.getFile()) return
  problem.value = jsonProblem(editor.getText())
  if (!problem.value) {
    editor.setMarkers([])
    return
  }
  const { line, character, message } = problem.value
  const start = { line, character }
  const end = { line, character: character + 1 }
  editor.setMarkers([{ severity: 'error', message, start, end }])
}

function save() {
  if (!editor.getFile()) return
  const text = editor.getText()
  if (text === saved) return
  saved = text
  emit('update:modelValue', text)
}

/** Tab indents, so Escape lets the next Tab leave the editor. */
function onKey(event: KeyboardEvent) {
  if (event.key === 'Tab' && leaving) event.stopPropagation()
  if (event.key !== 'Shift') leaving = event.key === 'Escape'
}

onMounted(() => {
  if (!host.value) return
  file.render({ file: source(), containerWrapper: host.value })
  editor.edit(file)
  watch(
    () => props.modelValue,
    (value) => {
      if (value === saved) return
      saved = value
      file.render({ file: source() })
    },
  )
  watch(theme, () => file.setThemeType(themeType()))
})
onBeforeUnmount(() => {
  save()
  editor.cleanUp()
  file.cleanUp()
})
</script>

<template>
  <div class="flex flex-col gap-2">
    <div
      ref="host"
      class="max-h-[60vh] min-h-48 cursor-text overflow-auto rounded-lg border border-input py-1 transition-colors [--diffs-font-family:var(--font-mono)] [--diffs-font-size:13px] [--diffs-line-height:1.6] focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50 [&>*]:[--diffs-dark-bg:var(--card)] [&>*]:[--diffs-light-bg:var(--card)]"
      @click.self="editor.focus()"
      @keydown.capture="onKey"
      @keydown.ctrl.s.prevent="save"
      @keydown.meta.s.prevent="save"
    />
    <p v-if="problem" role="status" class="text-sm text-destructive">{{ problem.message }}</p>
  </div>
</template>
