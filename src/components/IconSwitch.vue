<script setup lang="ts" generic="T extends string">
import type { Component } from 'vue'

import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

defineProps<{ options: readonly { value: T; label: string; icon: Component }[]; label: string }>()
const model = defineModel<T>({ required: true })
</script>

<template>
  <div
    class="flex gap-0.5 rounded-lg bg-sidebar-accent p-0.5"
    role="radiogroup"
    :aria-label="label"
  >
    <Tooltip v-for="o in options" :key="o.value">
      <TooltipTrigger as-child>
        <button
          type="button"
          role="radio"
          :aria-checked="model === o.value"
          :aria-label="o.label"
          class="grid size-7 place-items-center rounded-md text-sidebar-foreground/60 transition-colors hover:text-sidebar-foreground aria-checked:bg-sidebar aria-checked:text-sidebar-foreground aria-checked:shadow-sm [&_svg]:size-3.5"
          @click="model = o.value"
        >
          <component :is="o.icon" />
        </button>
      </TooltipTrigger>
      <TooltipContent>{{ o.label }}</TooltipContent>
    </Tooltip>
  </div>
</template>
