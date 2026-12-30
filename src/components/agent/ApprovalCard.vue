<script setup lang="ts">
import { TriangleAlertIcon } from '@lucide/vue'
import { ref } from 'vue'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { ToolItem } from '@/lib/types'
import { usePlugins, type Answer } from '@/stores/plugins'

import ToolInput from './ToolInput.vue'

const props = defineProps<{ item: ToolItem }>()

const plugins = usePlugins()
const feedback = ref('')

const answer = (value: Answer) =>
  plugins.answer(props.item.id, value, value === 'deny' ? feedback.value.trim() : undefined)
</script>

<template>
  <div class="flex flex-col gap-2.5 rounded-xl border bg-card p-3">
    <p
      v-for="reason in item.approval?.reasons"
      :key="reason"
      class="flex items-center gap-1.5 text-sm text-destructive"
    >
      <TriangleAlertIcon class="size-4 shrink-0" /> {{ reason }}
    </p>
    <ToolInput :item="item" />
    <div class="flex flex-wrap items-center gap-2">
      <Button size="sm" class="rounded-lg" @click="answer('allow')">Allow</Button>
      <Button
        v-if="item.approval?.always"
        size="sm"
        variant="outline"
        class="rounded-lg"
        @click="answer('always')"
      >
        Always allow
      </Button>
      <Input
        v-model="feedback"
        class="h-8 min-w-40 flex-1"
        placeholder="Tell the agent what to do instead"
        aria-label="Feedback"
        @keydown.enter="answer('deny')"
      />
      <Button size="sm" variant="ghost" class="rounded-lg" @click="answer('deny')">Deny</Button>
    </div>
  </div>
</template>
