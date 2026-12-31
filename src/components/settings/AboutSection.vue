<script setup lang="ts">
import { RefreshCwIcon } from '@lucide/vue'
import { getVersion } from '@tauri-apps/api/app'
import { onMounted, ref } from 'vue'
import { toast } from 'vue-sonner'

import { Button } from '@/components/ui/button'
import { reportError } from '@/lib/notify'
import { checkForUpdate } from '@/lib/updater'

const version = ref('')
const checking = ref(false)

onMounted(() => {
  getVersion()
    .then((v) => (version.value = v))
    .catch(reportError)
})

async function check() {
  checking.value = true
  try {
    if (!(await checkForUpdate())) toast.success('Up to date')
  } catch (e) {
    reportError(e)
  } finally {
    checking.value = false
  }
}
</script>

<template>
  <header class="flex min-h-9 items-center">
    <h2 class="text-xl font-semibold tracking-tight">About</h2>
  </header>
  <div class="flex items-center justify-between gap-4 rounded-2xl border bg-card px-4 py-3.5">
    <span class="text-sm font-medium">SimpleLLM {{ version }}</span>
    <Button size="sm" variant="outline" class="rounded-lg" :disabled="checking" @click="check">
      <RefreshCwIcon :class="checking && 'animate-spin'" /> Check for updates
    </Button>
  </div>
</template>
