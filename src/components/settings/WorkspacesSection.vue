<script setup lang="ts">
import { BoxIcon, PencilIcon, PlusIcon, Trash2Icon } from '@lucide/vue'
import { ref } from 'vue'

import ContextActions from '@/components/ContextActions.vue'
import DropdownActions from '@/components/DropdownActions.vue'
import { Button } from '@/components/ui/button'
import type { Action } from '@/lib/actions'
import type { Workspace } from '@/lib/types'
import { useSettings } from '@/stores/settings'

import WorkspaceDialog from './WorkspaceDialog.vue'

const settings = useSettings()
const dialogOpen = ref(false)
const editing = ref<Workspace>()

function openWorkspace(workspace?: Workspace) {
  editing.value = workspace
  dialogOpen.value = true
}

function workspaceActions(w: Workspace): Action[] {
  return [
    { label: 'Edit', icon: PencilIcon, run: () => openWorkspace(w) },
    {
      label: 'Delete',
      icon: Trash2Icon,
      destructive: true,
      separated: true,
      run: () => settings.removeWorkspace(w.id),
    },
  ]
}
</script>

<template>
  <header class="flex min-h-9 items-center justify-between gap-4">
    <h2 class="text-xl font-semibold tracking-tight">Workspaces</h2>
    <Button size="sm" class="press rounded-lg" @click="openWorkspace()">
      <PlusIcon /> Add workspace
    </Button>
  </header>
  <div
    v-if="settings.workspaces.length"
    class="divide-y overflow-hidden rounded-2xl border bg-card"
  >
    <ContextActions v-for="w in settings.workspaces" :key="w.id" :actions="workspaceActions(w)">
      <div class="flex items-center gap-3 px-4 py-3">
        <BoxIcon class="size-4 shrink-0 text-muted-foreground" />
        <button
          type="button"
          class="flex min-w-0 flex-1 flex-col gap-0.5 text-left"
          @click="openWorkspace(w)"
        >
          <span class="truncate text-sm font-medium">{{ w.name }}</span>
          <span class="truncate text-xs text-muted-foreground">{{
            w.model ?? 'Default model'
          }}</span>
        </button>
        <DropdownActions :actions="workspaceActions(w)" label="Workspace actions" />
      </div>
    </ContextActions>
  </div>
  <div
    v-else
    class="flex flex-col items-center gap-3 rounded-2xl border border-dashed px-6 py-10 text-center"
  >
    <p class="text-sm text-muted-foreground">No workspaces yet</p>
    <Button size="sm" variant="outline" class="rounded-lg" @click="openWorkspace()">
      <PlusIcon /> Add workspace
    </Button>
  </div>
  <WorkspaceDialog v-model:open="dialogOpen" :workspace="editing" />
</template>
