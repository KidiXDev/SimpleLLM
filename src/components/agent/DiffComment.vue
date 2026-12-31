<script setup lang="ts">
import { PencilIcon, Trash2Icon } from '@lucide/vue'
import { ref } from 'vue'

import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import type { ReviewComment } from '@/plugins/host/review'

const props = defineProps<{ comment: ReviewComment }>()
const emit = defineEmits<{ save: [text: string]; remove: [] }>()

const editing = ref(!props.comment.text)
const draft = ref(props.comment.text)

function save() {
  const text = draft.value.trim()
  if (!text) return
  emit('save', text)
  editing.value = false
}

function cancel() {
  if (!props.comment.text) emit('remove')
  draft.value = props.comment.text
  editing.value = false
}

function saveOnEnter(event: KeyboardEvent) {
  if (event.shiftKey || event.isComposing) return
  event.preventDefault()
  save()
}
</script>

<template>
  <div class="p-2 font-sans text-sm whitespace-normal">
    <form
      v-if="editing"
      class="flex flex-col gap-2 rounded-xl border bg-card p-2 shadow-(--lift)"
      @submit.prevent="save"
    >
      <Textarea
        v-model="draft"
        class="max-h-48 min-h-16"
        :aria-label="`Comment on ${comment.place}`"
        @vue:mounted="$event.el?.focus()"
        @keydown.enter="saveOnEnter"
        @keydown.esc.stop="cancel"
      />
      <div class="flex justify-end gap-2">
        <Button type="button" size="sm" variant="ghost" @click="cancel">Cancel</Button>
        <Button type="submit" size="sm" :disabled="!draft.trim()">Comment</Button>
      </div>
    </form>
    <div v-else class="flex items-start gap-1 rounded-xl border bg-card py-1.5 pr-1.5 pl-3">
      <p class="min-w-0 flex-1 py-0.5 wrap-break-word whitespace-pre-wrap">{{ comment.text }}</p>
      <Button size="icon-xs" variant="ghost" aria-label="Edit" @click="editing = true">
        <PencilIcon />
      </Button>
      <Button size="icon-xs" variant="ghost" aria-label="Delete" @click="emit('remove')">
        <Trash2Icon />
      </Button>
    </div>
  </div>
</template>
