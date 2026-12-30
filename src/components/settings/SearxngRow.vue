<script setup lang="ts">
import { DownloadIcon, PlayIcon, RefreshCwIcon, SquareIcon, Trash2Icon } from '@lucide/vue'
import { onMounted } from 'vue'

import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { useSearxng, type SearxngStatus } from '@/composables/useSearxng'
import { reportError } from '@/lib/notify'

const { status, busy, refresh, install, start, stop, remove } = useSearxng()

const STATUS_TEXT: Record<SearxngStatus, string> = {
  unavailable: 'Docker is not running',
  missing: 'Not installed',
  stopped: 'Stopped',
  running: 'Running',
}

onMounted(() => refresh().catch(reportError))
</script>

<template>
  <div class="flex min-h-15 items-center gap-4 px-4 py-3.5">
    <span class="text-sm font-medium sm:w-32">SearXNG</span>
    <span class="flex-1 text-sm text-muted-foreground" role="status">
      {{ busy ?? (status && STATUS_TEXT[status]) }}
    </span>
    <Spinner v-if="busy || !status" />
    <div v-else class="flex gap-2">
      <Button
        v-if="status === 'unavailable'"
        size="sm"
        variant="outline"
        class="rounded-lg"
        @click="refresh().catch(reportError)"
      >
        <RefreshCwIcon /> Check again
      </Button>
      <Button
        v-else-if="status === 'missing'"
        size="sm"
        class="press rounded-lg"
        @click="install().catch(reportError)"
      >
        <DownloadIcon /> Install
      </Button>
      <template v-else>
        <Button
          v-if="status === 'running'"
          size="sm"
          variant="outline"
          class="rounded-lg"
          @click="stop().catch(reportError)"
        >
          <SquareIcon /> Stop
        </Button>
        <Button v-else size="sm" class="press rounded-lg" @click="start().catch(reportError)">
          <PlayIcon /> Start
        </Button>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label="Remove SearXNG"
          @click="remove().catch(reportError)"
        >
          <Trash2Icon />
        </Button>
      </template>
    </div>
  </div>
</template>
