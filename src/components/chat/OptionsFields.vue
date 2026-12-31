<script setup lang="ts">
import { useId } from 'vue'

import Segmented from '@/components/Segmented.vue'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import type { ChatOptions, ResolvedOptions } from '@/lib/types'
import { MIN_CONTEXT_TOKENS } from '@/stores/settings'

import ParamsFields from './ParamsFields.vue'

const props = defineProps<{
  options: ChatOptions
  /** What applies to the values left unset. */
  inherited: Partial<ResolvedOptions>
  promptPlaceholder: string
}>()
const emit = defineEmits<{ update: [patch: Partial<ChatOptions>] }>()

const id = useId()

const CAPABILITIES = [
  { key: 'webSearch', label: 'Web search' },
  { key: 'vision', label: 'Images' },
] as const
type Capability = (typeof CAPABILITIES)[number]['key']

const name = (on: boolean) => (on ? 'On' : 'Off')

function choices(key: Capability) {
  const inherited = props.inherited[key]
  return [
    {
      value: 'default',
      label: inherited === undefined ? 'Default' : `Default (${name(inherited)})`,
    },
    { value: 'on', label: name(true) },
    { value: 'off', label: name(false) },
  ]
}

function choice(key: Capability) {
  const value = props.options[key]
  return value === null ? 'default' : value ? 'on' : 'off'
}

function setContextTokens(raw: string) {
  const value = Math.round(Number(raw))
  if (!raw) emit('update', { contextTokens: null })
  else if (value >= MIN_CONTEXT_TOKENS) emit('update', { contextTokens: value })
}
</script>

<template>
  <div class="flex flex-col gap-5">
    <div class="flex flex-col gap-2">
      <Label :for="`${id}-prompt`">System prompt</Label>
      <Textarea
        :id="`${id}-prompt`"
        class="max-h-72 min-h-28"
        :model-value="options.systemPrompt"
        :placeholder="inherited.systemPrompt || promptPlaceholder"
        @change="emit('update', { systemPrompt: ($event.target as HTMLTextAreaElement).value })"
      />
    </div>
    <div class="flex flex-col gap-2">
      <Label :for="`${id}-context`">Context limit</Label>
      <InputGroup>
        <InputGroupInput
          :id="`${id}-context`"
          type="number"
          :min="MIN_CONTEXT_TOKENS"
          :model-value="options.contextTokens ?? undefined"
          :placeholder="String(inherited.contextTokens ?? 'Default')"
          @change="setContextTokens(($event.target as HTMLInputElement).value)"
        />
        <InputGroupAddon align="inline-end">tokens</InputGroupAddon>
      </InputGroup>
    </div>
    <ParamsFields
      :model-value="options.params"
      :inherited="inherited.params"
      @update:model-value="emit('update', { params: $event })"
    />
    <div
      v-for="{ key, label } in CAPABILITIES"
      :key="key"
      class="flex flex-wrap items-center justify-between gap-2"
    >
      <Label as="span">{{ label }}</Label>
      <Segmented
        :model-value="choice(key)"
        :options="choices(key)"
        :label="label"
        @update:model-value="
          emit('update', { [key]: $event === 'default' ? null : $event === 'on' })
        "
      />
    </div>
  </div>
</template>
