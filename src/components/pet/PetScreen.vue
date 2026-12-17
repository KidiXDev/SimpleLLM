<script setup lang="ts">
import { useDateFormat, useIntervalFn, useNow } from '@vueuse/core'
import { cn } from 'cn'
import { computed } from 'vue'

import { usePet } from '@/composables/usePet'
import type { PetMood } from '@/lib/pet'

import PixelPet from './PixelPet.vue'

const props = withDefaults(defineProps<{ size?: 'perch' | 'stage' }>(), { size: 'stage' })

const BAR_CELLS = 24
const STATUS: Record<PetMood, string> = {
  idle: 'Ready',
  thinking: 'Thinking',
  happy: 'Done',
  sad: 'Error',
  sleep: 'No provider',
}

const { mood, masked, seconds, model, typing } = usePet()
const clock = useDateFormat(useNow({ scheduler: (cb) => useIntervalFn(cb, 30_000) }), 'HH:mm')
const status = computed(() =>
  masked.value && mood.value === 'idle' ? 'Private' : STATUS[mood.value],
)
const cells = computed(() => Math.min(seconds.value + 1, BAR_CELLS))
</script>

<template>
  <div
    :class="
      cn(
        'bg-bezel shadow-[0_2px_4px_oklch(0.3_0.06_172/0.18),0_10px_24px_-10px_oklch(0.3_0.08_172/0.45),inset_0_1px_2px_oklch(1_0_0/0.35),inset_0_-2px_4px_oklch(0_0_0/0.15)]',
        props.size === 'stage'
          ? 'w-80 rounded-[1.75rem] p-2.5 [&_.pixel-text]:text-[16px]'
          : 'rounded-[0.875rem] p-1',
      )
    "
  >
    <div
      role="img"
      :aria-label="`Pip: ${status}`"
      :class="
        cn(
          'relative flex flex-col justify-between overflow-hidden shadow-[inset_0_2px_6px_oklch(0_0_0/0.22)] transition-colors duration-300',
          masked ? 'bg-lcd-ink text-lcd' : 'lcd-dots text-lcd-ink',
          props.size === 'stage'
            ? 'h-52 rounded-[1.125rem] p-3'
            : 'h-13 w-19 items-center justify-center rounded-[0.625rem]',
        )
      "
    >
      <div v-if="size === 'stage'" class="pixel-text flex items-center justify-between">
        <span>{{ status }}</span>
        <span class="tabular-nums">{{ clock }}</span>
      </div>

      <PixelPet
        :mood="mood"
        :masked="masked"
        :typing="typing"
        :class="cn('mx-auto', props.size === 'stage' ? 'w-[132px]' : 'w-[44px]')"
      />

      <div v-if="size === 'stage'" class="pixel-text flex items-center gap-2">
        <template v-if="mood === 'thinking'">
          <span class="flex flex-1 gap-px" aria-hidden="true">
            <span v-for="i in cells" :key="i" class="h-4 w-2 bg-current" />
          </span>
          <span class="tabular-nums">{{ seconds }}s</span>
        </template>
        <span v-else class="truncate">{{ model ?? '—' }}</span>
      </div>
    </div>
  </div>
</template>
