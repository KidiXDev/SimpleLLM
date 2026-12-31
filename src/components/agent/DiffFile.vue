<script setup lang="ts">
import { ChevronRightIcon } from '@lucide/vue'
import { computedAsync } from '@vueuse/core'
import { computed, defineAsyncComponent, useTemplateRef, watch } from 'vue'

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { reportError } from '@/lib/notify'
import { loadPatch, parsePatch, type ChangedFile } from '@/plugins/host/changes'
import { commentTarget, type LineRange } from '@/plugins/host/review'
import { useReviews } from '@/stores/reviews'

import DiffComment from './DiffComment.vue'
import LineCounts from './LineCounts.vue'

const DiffEditor = defineAsyncComponent(() => import('./DiffEditor.vue'))

const MAX_LINES = 5000

const props = defineProps<{ file: ChangedFile; conversationId: string; scope: string }>()
const open = defineModel<boolean>('open', { required: true })

const reviews = useReviews()
const nameStart = computed(() => props.file.name.lastIndexOf('/') + 1)

const patch = computedAsync<string | undefined>(
  async () => (open.value ? loadPatch(props.file) : undefined),
  undefined,
  { onError: reportError },
)
const lines = computed(() => parsePatch(patch.value ?? ''))

const comments = computed(() =>
  reviews
    .of(props.conversationId)
    .filter((c) => c.scope === props.scope && c.file === props.file.name),
)

function startComment(range: LineRange) {
  const target = commentTarget(lines.value, range)
  if (!target) return
  reviews.add(props.conversationId, { ...target, scope: props.scope, file: props.file.name })
}

const item = useTemplateRef<HTMLElement>('item')
watch(open, (now) => now && item.value?.scrollIntoView({ block: 'nearest' }), {
  immediate: true,
  flush: 'post',
})
</script>

<template>
  <li ref="item" class="border-b">
    <Collapsible v-model:open="open">
      <CollapsibleTrigger
        class="group sticky top-0 z-10 flex w-full min-w-0 items-center gap-2 bg-background px-4 py-2 text-left hover:bg-muted data-[state=open]:border-b"
        :title="file.name"
      >
        <ChevronRightIcon
          class="size-3.5 shrink-0 text-muted-foreground transition-transform group-data-[state=open]:rotate-90"
        />
        <span class="flex min-w-0 flex-1 overflow-hidden font-mono text-xs">
          <span class="truncate text-muted-foreground">{{ file.name.slice(0, nameStart) }}</span>
          <span class="shrink-0">{{ file.name.slice(nameStart) }}</span>
        </span>
        <LineCounts :counts="file" />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <DiffEditor
          v-if="patch !== undefined && lines.length"
          :patch="patch"
          :max-lines="MAX_LINES"
          :comments="comments"
          @comment="startComment"
        >
          <template #comment="{ comment }">
            <DiffComment
              :comment="comment"
              @save="comment.text = $event"
              @remove="reviews.remove(conversationId, [comment.id])"
            />
          </template>
        </DiffEditor>
        <p v-if="lines.length > MAX_LINES" class="px-4 py-2 text-xs text-muted-foreground">
          +{{ lines.length - MAX_LINES }} more lines
        </p>
        <p
          v-if="patch !== undefined && !lines.length"
          class="px-4 py-2 text-xs text-muted-foreground"
        >
          {{ file.added === null ? 'Binary or too large to show' : 'No text changes' }}
        </p>
      </CollapsibleContent>
    </Collapsible>
  </li>
</template>
