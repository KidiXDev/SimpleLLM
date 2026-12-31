<script setup lang="ts">
import { XIcon } from '@lucide/vue'

import { Button } from '@/components/ui/button'

defineProps<{ title: string }>()
const emit = defineEmits<{ close: [] }>()
</script>

<template>
  <aside
    class="absolute inset-0 z-20 flex flex-col border-l bg-background lg:static lg:w-[clamp(24rem,50%,60rem)] lg:shrink-0"
    :aria-label="title"
    @keydown.esc="emit('close')"
  >
    <div class="flex h-12 shrink-0 items-center gap-2 pr-3 pl-4">
      <h2 class="truncate text-sm font-medium">{{ title }}</h2>
      <slot name="summary" />
      <div class="ml-auto flex shrink-0 items-center gap-1">
        <slot name="actions" />
        <Button size="icon-sm" variant="ghost" aria-label="Close" @click="emit('close')">
          <XIcon />
        </Button>
      </div>
    </div>
    <slot />
  </aside>
</template>
