<script setup lang="ts">
import type { HTMLAttributes } from 'vue'

import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@/components/ui/context-menu'
import { runAction, type Action } from '@/lib/actions'

defineProps<{ actions: Action[]; disabled?: boolean; class?: HTMLAttributes['class'] }>()
const emit = defineEmits<{ open: [] }>()
</script>

<template>
  <ContextMenu @update:open="(open) => open && emit('open')">
    <ContextMenuTrigger as-child :disabled :class="$props.class">
      <slot />
    </ContextMenuTrigger>
    <ContextMenuContent class="min-w-44 rounded-xl p-1 shadow-(--lift)">
      <template v-for="a in actions" :key="a.label">
        <ContextMenuSeparator v-if="a.separated" />
        <ContextMenuItem
          class="rounded-lg px-2 py-1.5"
          :variant="a.destructive ? 'destructive' : 'default'"
          :disabled="a.disabled"
          @select="runAction(a)"
        >
          <component :is="a.icon" />
          {{ a.label }}
        </ContextMenuItem>
      </template>
    </ContextMenuContent>
  </ContextMenu>
</template>
