<script setup lang="ts">
import { CheckIcon, ChevronDownIcon, CircleIcon, ListTodoIcon, LoaderCircleIcon } from '@lucide/vue'
import type { Todo } from '@plugins/sdk'
import { computed, ref } from 'vue'

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'

const props = defineProps<{ todos: Todo[]; live: boolean }>()

const toggled = ref<boolean>()
const open = computed(() => toggled.value ?? props.live)

const done = computed(() => props.todos.filter((t) => t.status === 'done').length)
const current = computed(() => props.todos.find((t) => t.status === 'active')?.text)
const title = computed(() => (!open.value && props.live && current.value) || 'Tasks')
</script>

<template>
  <Collapsible
    as="section"
    aria-label="Tasks"
    :open="open"
    class="rounded-2xl border bg-card text-sm"
    @update:open="toggled = $event"
  >
    <CollapsibleTrigger
      class="group/tasks flex w-full items-center gap-2 rounded-2xl px-4 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
    >
      <ListTodoIcon class="size-4 shrink-0 text-muted-foreground" />
      <span class="min-w-0 truncate">{{ title }}</span>
      <span class="shrink-0 text-xs text-muted-foreground tabular-nums"
        >{{ done }}/{{ todos.length }}</span
      >
      <ChevronDownIcon
        class="ml-auto size-4 shrink-0 text-muted-foreground transition-transform group-aria-expanded/tasks:rotate-180"
      />
    </CollapsibleTrigger>
    <CollapsibleContent>
      <ul class="flex max-h-48 flex-col gap-1.5 overflow-y-auto px-4 pb-3">
        <li
          v-for="(todo, i) in todos"
          :key="i"
          class="flex items-start gap-2"
          :class="todo.status === 'done' && 'text-muted-foreground line-through'"
          :aria-current="todo.status === 'active' ? 'step' : undefined"
        >
          <CheckIcon v-if="todo.status === 'done'" class="mt-0.5 size-4 shrink-0 animate-pop" />
          <LoaderCircleIcon
            v-else-if="todo.status === 'active' && live"
            class="mt-0.5 size-4 shrink-0 animate-spin text-primary"
          />
          <CircleIcon v-else class="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          {{ todo.text }}
        </li>
      </ul>
    </CollapsibleContent>
  </Collapsible>
</template>
