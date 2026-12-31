<script setup lang="ts">
import { refThrottled } from '@vueuse/core'
import { computed, ref, watch } from 'vue'

import Elapsed from '@/components/agent/Elapsed.vue'
import type { Variant } from '@/lib/types'
import { currentWork } from '@/lib/work'

import TokenCount from './TokenCount.vue'

const MIN_LABEL_TIME = 1000

const props = defineProps<{ variant: Variant; tokens: number | undefined }>()

const work = refThrottled(
  computed(() => currentWork(props.variant)),
  MIN_LABEL_TIME,
)
const startedAt = ref(Date.now())
watch(
  () => work.value.id,
  () => (startedAt.value = Date.now()),
)
</script>

<template>
  <div class="flex h-6 animate-rise items-center gap-2.5 text-sm text-muted-foreground">
    <span
      aria-hidden="true"
      class="size-3 shrink-0 rounded-full bg-primary"
      :class="work.waiting ? 'animate-pulse' : 'animate-morph'"
    />
    <span :key="work.label" class="animate-rise">
      <span class="shimmer motion-reduce:shimmer-none">{{ work.label }}</span>
    </span>
    <Elapsed
      :key="work.id"
      :since="work.since ?? startedAt"
      :before="0"
      class="animate-rise text-xs animation-delay-1000"
    />
    <TokenCount v-if="tokens" direction="down" :value="tokens" class="text-xs" />
  </div>
</template>
