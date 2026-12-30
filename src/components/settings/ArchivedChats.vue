<script setup lang="ts">
import { ArchiveRestoreIcon, Trash2Icon } from '@lucide/vue'
import { computed } from 'vue'

import DeleteConfirmDialog from '@/components/DeleteConfirmDialog.vue'
import { Button } from '@/components/ui/button'
import { useDeleteConfirm } from '@/composables/useDeleteConfirm'
import { reportError } from '@/lib/notify'
import type { Conversation } from '@/lib/types'
import { useChats } from '@/stores/chats'

const chats = useChats()
const archived = computed(() => chats.sorted.filter((c) => c.archived))
const deletion = useDeleteConfirm((c: Conversation) => chats.remove(c.id))
const { target: deleting, open: deleteOpen } = deletion
</script>

<template>
  <div v-if="archived.length" class="flex flex-col gap-2">
    <h3 class="px-1 text-sm font-medium">Archived</h3>
    <div class="divide-y rounded-2xl border bg-card">
      <div v-for="c in archived" :key="c.id" class="flex items-center gap-2 px-4 py-2">
        <RouterLink :to="`/c/${c.id}`" class="flex-1 truncate text-sm hover:underline">
          {{ c.title }}
        </RouterLink>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label="Unarchive"
          @click="chats.setFlags(c, { archived: false }).catch(reportError)"
        >
          <ArchiveRestoreIcon />
        </Button>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label="Delete"
          @click="deletion.action(c).run()"
        >
          <Trash2Icon />
        </Button>
      </div>
    </div>
  </div>
  <DeleteConfirmDialog
    v-model:open="deleteOpen"
    :name="deleting?.title"
    :temporary-files="!!deleting?.agent"
    @confirm="deletion.confirm().catch(reportError)"
  />
</template>
