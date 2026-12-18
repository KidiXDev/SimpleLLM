<script setup lang="ts">
import { CheckIcon } from '@lucide/vue'
import { computed } from 'vue'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { reportError } from '@/lib/notify'
import { PERMISSION_LABELS } from '@/plugins/host/manifest'
import { usePlugins } from '@/stores/plugins'

const pluginId = defineModel<string | null>({ required: true })

const plugins = usePlugins()
const manifest = computed(() => (pluginId.value ? plugins.byId(pluginId.value)?.manifest : null))

function approve() {
  const id = pluginId.value
  if (id) plugins.setEnabled(id, true, true).catch(reportError)
}
</script>

<template>
  <AlertDialog :open="!!manifest" @update:open="!$event && (pluginId = null)">
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>Enable {{ manifest?.name }}?</AlertDialogTitle>
        <AlertDialogDescription>It will be able to:</AlertDialogDescription>
      </AlertDialogHeader>
      <ul class="flex flex-col gap-1.5 text-sm">
        <li v-for="p in manifest?.permissions" :key="p" class="flex items-center gap-2">
          <CheckIcon class="size-4 text-muted-foreground" />{{ PERMISSION_LABELS[p] }}
        </li>
      </ul>
      <AlertDialogFooter>
        <AlertDialogCancel>Cancel</AlertDialogCancel>
        <AlertDialogAction @click="approve">Enable</AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
</template>
