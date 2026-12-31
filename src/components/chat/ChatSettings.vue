<script setup lang="ts">
import { SlidersHorizontalIcon } from '@lucide/vue'
import { computed, ref } from 'vue'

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
import { DEFAULT_CHAT_PROMPT, DEFAULT_ROLEPLAY_PROMPT } from '@/lib/prompt'
import { newId, type Conversation } from '@/lib/types'
import { useChats } from '@/stores/chats'
import { useSettings } from '@/stores/settings'

import OptionsFields from './OptionsFields.vue'

const props = defineProps<{ conversation: Conversation }>()

const chats = useChats()
const settings = useSettings()
const workspaceName = ref('')
const inherited = computed(() => {
  const { mode, providerId, model } = props.conversation
  return settings.chatOptions({ mode, providerId, model })
})

const update = (patch: Partial<Conversation>) => {
  chats.update(props.conversation, patch).catch((e: unknown) => console.error(e))
}

function applyWorkspace(id: unknown) {
  if (typeof id !== 'string') return
  chats.applyWorkspace(props.conversation, id).catch((e: unknown) => console.error(e))
}

async function saveWorkspace() {
  const c = props.conversation
  const { webSearch, vision } = settings.chatOptions(c)
  const workspace = {
    id: newId(),
    name: workspaceName.value.trim(),
    providerId: c.providerId,
    model: c.model,
    systemPrompt: c.systemPrompt,
    params: { ...c.params },
    webSearch,
    vision,
  }
  await settings.saveWorkspace(workspace)
  update({ workspaceId: workspace.id })
  workspaceName.value = ''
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
        <div v-if="settings.workspaces.length" class="flex flex-col gap-2">
          <Label>Workspace</Label>
          <Select
            :model-value="conversation.workspaceId ?? undefined"
            @update:model-value="applyWorkspace"
          >
            <SelectTrigger class="w-full"><SelectValue placeholder="None" /></SelectTrigger>
            <SelectContent>
              <SelectItem v-for="p in settings.workspaces" :key="p.id" :value="p.id">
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

        <OptionsFields
          :options="conversation"
          :inherited="inherited"
          :auto-compact="conversation.mode === 'agent'"
          :prompt-placeholder="
            conversation.mode === 'roleplay'
              ? DEFAULT_ROLEPLAY_PROMPT
              : conversation.mode === 'chat'
                ? DEFAULT_CHAT_PROMPT
                : ''
          "
          @update="update"
        />

        <form class="flex gap-2" @submit.prevent="saveWorkspace">
          <Input v-model="workspaceName" placeholder="Workspace name" aria-label="Workspace name" />
          <Button type="submit" variant="outline" :disabled="!workspaceName.trim()"
            >Save as workspace</Button
          >
        </form>
      </div>
    </SheetContent>
  </Sheet>
</template>
