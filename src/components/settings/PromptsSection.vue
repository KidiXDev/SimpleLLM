<script setup lang="ts">
import { PlusIcon, Trash2Icon } from '@lucide/vue'

import { Button } from '@/components/ui/button'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group'
import { Textarea } from '@/components/ui/textarea'
import { reportError } from '@/lib/notify'
import { newId, type SavedPrompt } from '@/lib/types'
import { useSettings } from '@/stores/settings'

const settings = useSettings()

const toCommand = (raw: string) =>
  raw.trim().replace(/^\/+/, '').replace(/\s+/g, '-').toLowerCase() || 'prompt'

const save = (p: SavedPrompt) => settings.savePrompt(p).catch(reportError)
</script>

<template>
  <header class="flex min-h-9 items-center justify-between gap-4">
    <h2 class="text-xl font-semibold tracking-tight">Prompts</h2>
    <Button
      size="sm"
      class="press rounded-lg"
      @click="save({ id: newId(), command: 'new-prompt', content: '' })"
    >
      <PlusIcon /> Add prompt
    </Button>
  </header>
  <TransitionGroup tag="div" name="list" class="flex flex-col gap-3">
    <div
      v-for="p in settings.prompts"
      :key="p.id"
      class="flex flex-col gap-2 rounded-2xl border bg-card p-3"
    >
      <div class="flex items-center gap-2">
        <InputGroup class="h-8">
          <InputGroupAddon>/</InputGroupAddon>
          <InputGroupInput
            :model-value="p.command"
            aria-label="Command"
            class="font-medium"
            @change="save({ ...p, command: toCommand(($event.target as HTMLInputElement).value) })"
          />
        </InputGroup>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label="Delete prompt"
          @click="settings.removePrompt(p.id).catch(reportError)"
        >
          <Trash2Icon />
        </Button>
      </div>
      <Textarea
        :model-value="p.content"
        placeholder="Prompt"
        aria-label="Prompt"
        class="min-h-20"
        @change="save({ ...p, content: ($event.target as HTMLTextAreaElement).value })"
      />
    </div>
  </TransitionGroup>
</template>
