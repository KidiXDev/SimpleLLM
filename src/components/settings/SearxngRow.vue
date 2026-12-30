<script setup lang="ts">
import {
  DownloadIcon,
  ExternalLinkIcon,
  PlayIcon,
  SquareIcon,
  Trash2Icon,
  TriangleAlertIcon,
} from '@lucide/vue'
import { useTimeoutPoll } from '@vueuse/core'
import { computed, onMounted } from 'vue'

import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { DOWNLOAD_BYTES, hasDockerProblem, STATUS_TEXT, useSearxng } from '@/composables/useSearxng'
import { openExternal } from '@/lib/links'
import { reportError } from '@/lib/notify'

const DOCKER_URL = 'https://docs.docker.com/get-started/get-docker/'
const DOCKER_CHECK_INTERVAL = 3000

const { status, busy, downloaded, refresh, install, start, stop, remove } = useSearxng()

const megabytes = (bytes: number) => Math.round(bytes / 1_000_000)
const size = `${megabytes(DOWNLOAD_BYTES)} MB`
const received = computed(() => Math.min(downloaded.value ?? 0, DOWNLOAD_BYTES))
const percent = computed(() => Math.round((received.value / DOWNLOAD_BYTES) * 100))
const blocked = computed(() => !busy.value && hasDockerProblem(status.value))

onMounted(() => refresh().catch(reportError))

useTimeoutPoll(async () => {
  if (status.value === 'offline' && !busy.value) await refresh()
}, DOCKER_CHECK_INTERVAL)
</script>

<template>
  <div class="flex flex-col gap-3 px-4 py-3.5">
    <div class="flex min-h-8 items-center gap-4">
      <span class="text-sm font-medium sm:w-32">SearXNG</span>
      <div
        class="flex flex-1 items-center gap-2 text-sm"
        :class="blocked ? 'text-destructive' : 'text-muted-foreground'"
      >
        <TriangleAlertIcon v-if="blocked" class="size-4 shrink-0" />
        <span role="status">{{ busy ?? (status && STATUS_TEXT[status]) }}</span>
        <span v-if="downloaded !== undefined" class="tabular-nums">
          {{ megabytes(received) }} of {{ size }}
        </span>
        <span v-else-if="status === 'missing' && !busy">{{ size }}</span>
      </div>
      <Spinner v-if="busy || !status" />
      <Button
        v-else-if="status === 'noDocker'"
        size="sm"
        variant="outline"
        class="rounded-lg"
        @click="openExternal(DOCKER_URL)"
      >
        <ExternalLinkIcon /> Get Docker
      </Button>
      <Button
        v-else-if="status === 'missing'"
        size="sm"
        class="press rounded-lg"
        @click="install().catch(reportError)"
      >
        <DownloadIcon /> Install
      </Button>
      <div v-else-if="!blocked" class="flex gap-2">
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
      </div>
    </div>
    <div
      v-if="downloaded !== undefined"
      role="progressbar"
      aria-label="Download"
      aria-valuemin="0"
      aria-valuemax="100"
      :aria-valuenow="percent"
      class="h-1.5 overflow-hidden rounded-full bg-muted"
    >
      <div
        class="h-full rounded-full bg-primary transition-[width] duration-200"
        :style="{ width: `${percent}%` }"
      />
    </div>
  </div>
</template>
