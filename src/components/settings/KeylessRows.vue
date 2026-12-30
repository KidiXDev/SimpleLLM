<script setup lang="ts">
import { useIntervalFn, useNow } from '@vueuse/core'

import { activePause, clockTime, KEYLESS_PROVIDERS, type Pause } from '@/lib/keyless'

const PAUSE_TEXT: Record<Pause['reason'], string> = {
  limited: 'Limit reached',
  refused: 'Unavailable',
}

const now = useNow({ scheduler: (update) => useIntervalFn(update, 1000) })

function pauseText(name: string): string | null {
  const pause = activePause(name, now.value.getTime())
  return pause ? `${PAUSE_TEXT[pause.reason]} until ${clockTime(pause.until)}` : null
}
</script>

<template>
  <ul class="grid gap-2 px-4 py-3.5 sm:grid-cols-2">
    <li
      v-for="{ name } in KEYLESS_PROVIDERS"
      :key="name"
      class="flex min-h-10 items-center justify-between gap-3 rounded-lg bg-muted px-3 text-sm"
    >
      <span class="font-medium">{{ name }}</span>
      <span v-if="pauseText(name)" class="text-xs text-muted-foreground">
        {{ pauseText(name) }}
      </span>
    </li>
  </ul>
</template>
