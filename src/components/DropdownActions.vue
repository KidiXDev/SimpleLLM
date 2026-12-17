<script setup lang="ts">
import { EllipsisIcon } from '@lucide/vue'

import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { runAction, type Action } from '@/lib/actions'

withDefaults(defineProps<{ actions: Action[]; label?: string; side?: 'right' | 'bottom' }>(), {
  label: 'More',
  side: 'bottom',
})
</script>

<template>
  <DropdownMenu>
    <DropdownMenuTrigger as-child>
      <slot>
        <Button size="icon-sm" variant="ghost" :aria-label="label"><EllipsisIcon /></Button>
      </slot>
    </DropdownMenuTrigger>
    <DropdownMenuContent :side="side" align="start" class="min-w-44 rounded-xl p-1">
      <template v-for="a in actions" :key="a.label">
        <DropdownMenuSeparator v-if="a.separated" />
        <DropdownMenuItem
          class="rounded-lg px-2 py-1.5"
          :variant="a.destructive ? 'destructive' : 'default'"
          :disabled="a.disabled"
          @select="runAction(a)"
        >
          <component :is="a.icon" /> {{ a.label }}
        </DropdownMenuItem>
      </template>
    </DropdownMenuContent>
  </DropdownMenu>
</template>
