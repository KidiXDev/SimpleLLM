<script setup lang="ts">
import { SlidersHorizontalIcon } from '@lucide/vue'
import { ref } from 'vue'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet'
import { Textarea } from '@/components/ui/textarea'
import { DEFAULT_ROLEPLAY_PROMPT } from '@/lib/prompt'
import { newId, type Conversation, type Params } from '@/lib/types'
import { useChats } from '@/stores/chats'
import { useSettings } from '@/stores/settings'

const props = defineProps<{ conversation: Conversation }>()

const chats = useChats()
const settings = useSettings()
const presetName = ref('')

const PARAMS: { key: keyof Params; label: string; step: number; min: number; max?: number }[] = [
  { key: 'temperature', label: 'Temperature', step: 0.05, min: 0, max: 2 },
  { key: 'top_p', label: 'Top P', step: 0.05, min: 0, max: 1 },
  { key: 'max_tokens', label: 'Max tokens', step: 1, min: 1 },
  { key: 'frequency_penalty', label: 'Frequency penalty', step: 0.1, min: -2, max: 2 },
  { key: 'presence_penalty', label: 'Presence penalty', step: 0.1, min: -2, max: 2 },
]

const update = (patch: Partial<Conversation>) => {
  chats.update(props.conversation, patch).catch((e: unknown) => console.error(e))
}

function setParam(key: keyof Params, raw: string | number) {
  const params = { ...props.conversation.params }
  const value = Number(raw)
  if (raw === '' || Number.isNaN(value)) delete params[key]
  else params[key] = value
  update({ params })
}

function applyPreset(id: unknown) {
  const preset = settings.presets.find((p) => p.id === id)
  if (preset) update({ systemPrompt: preset.systemPrompt, params: { ...preset.params } })
}

async function savePreset() {
  await settings.savePreset({
    id: newId(),
    name: presetName.value.trim(),
    systemPrompt: props.conversation.systemPrompt,
    params: { ...props.conversation.params },
  })
  presetName.value = ''
}
</script>

<template>
  <Sheet>
    <SheetTrigger as-child>
      <Button size="icon-sm" variant="ghost" aria-label="Chat settings">
        <SlidersHorizontalIcon />
      </Button>
    </SheetTrigger>
    <SheetContent class="flex flex-col gap-0 overflow-y-auto sm:max-w-md">
      <SheetHeader>
        <SheetTitle>Chat settings</SheetTitle>
      </SheetHeader>
      <div class="flex flex-col gap-5 px-4 pb-6">
        <div v-if="settings.presets.length" class="flex flex-col gap-2">
          <Label>Preset</Label>
          <Select @update:model-value="applyPreset">
            <SelectTrigger class="w-full"><SelectValue placeholder="Apply preset" /></SelectTrigger>
            <SelectContent>
              <SelectItem v-for="p in settings.presets" :key="p.id" :value="p.id">
                {{ p.name }}
              </SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div v-if="conversation.mode === 'roleplay'" class="flex flex-col gap-2">
          <Label>Persona</Label>
          <Select
            :model-value="conversation.personaId ?? 'none'"
            @update:model-value="update({ personaId: $event === 'none' ? null : String($event) })"
          >
            <SelectTrigger class="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="none">Default (User)</SelectItem>
              <SelectItem v-for="p in settings.personas" :key="p.id" :value="p.id">
                {{ p.name }}
              </SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div class="flex flex-col gap-2">
          <Label for="system-prompt">System prompt</Label>
          <Textarea
            id="system-prompt"
            class="max-h-80 min-h-28"
            :model-value="conversation.systemPrompt"
            :placeholder="
              conversation.mode === 'roleplay'
                ? DEFAULT_ROLEPLAY_PROMPT
                : 'You are a helpful assistant.'
            "
            @change="update({ systemPrompt: ($event.target as HTMLTextAreaElement).value })"
          />
        </div>

        <div class="grid grid-cols-2 gap-3">
          <div v-for="p in PARAMS" :key="p.key" class="flex flex-col gap-2">
            <Label :for="p.key">{{ p.label }}</Label>
            <Input
              :id="p.key"
              type="number"
              placeholder="Default"
              :step="p.step"
              :min="p.min"
              :max="p.max"
              :model-value="conversation.params[p.key]"
              @change="setParam(p.key, ($event.target as HTMLInputElement).value)"
            />
          </div>
        </div>

        <form class="flex gap-2" @submit.prevent="savePreset">
          <Input v-model="presetName" placeholder="Preset name" />
          <Button type="submit" variant="outline" :disabled="!presetName.trim()"
            >Save preset</Button
          >
        </form>
      </div>
    </SheetContent>
  </Sheet>
</template>
