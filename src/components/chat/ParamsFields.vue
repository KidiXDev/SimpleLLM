<script setup lang="ts">
import { useId } from 'vue'

import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { Params } from '@/lib/types'

defineProps<{ inherited?: Params | undefined }>()
const params = defineModel<Params>({ required: true })
const id = useId()

type NumberParam = Exclude<keyof Params, 'reasoning_effort'>

const FIELDS: { key: NumberParam; label: string; step: number; min: number; max?: number }[] = [
  { key: 'temperature', label: 'Temperature', step: 0.05, min: 0, max: 2 },
  { key: 'top_p', label: 'Top P', step: 0.05, min: 0, max: 1 },
  { key: 'max_tokens', label: 'Max tokens', step: 1, min: 1 },
  { key: 'frequency_penalty', label: 'Frequency penalty', step: 0.1, min: -2, max: 2 },
  { key: 'presence_penalty', label: 'Presence penalty', step: 0.1, min: -2, max: 2 },
]

function setParam(key: NumberParam, raw: string) {
  const next = { ...params.value }
  const value = Number(raw)
  if (raw === '' || Number.isNaN(value)) delete next[key]
  else next[key] = value
  params.value = next
}
</script>

<template>
  <div class="grid grid-cols-2 gap-3">
    <div v-for="f in FIELDS" :key="f.key" class="flex flex-col gap-2">
      <Label :for="`${id}-${f.key}`">{{ f.label }}</Label>
      <Input
        :id="`${id}-${f.key}`"
        type="number"
        :placeholder="String(inherited?.[f.key] ?? 'Default')"
        :step="f.step"
        :min="f.min"
        :max="f.max"
        :model-value="params[f.key]"
        @change="setParam(f.key, ($event.target as HTMLInputElement).value)"
      />
    </div>
  </div>
</template>
