<script setup lang="ts">
import { ref, watch } from 'vue'

import ModelPicker from '@/components/chat/ModelPicker.vue'
import ParamsFields from '@/components/chat/ParamsFields.vue'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { reportError } from '@/lib/notify'
import { newId, type Workspace } from '@/lib/types'
import { useSettings } from '@/stores/settings'

const props = defineProps<{ workspace?: Workspace | undefined }>()
const open = defineModel<boolean>('open', { required: true })

const settings = useSettings()

const blank = (): Workspace => ({
  id: newId(),
  name: '',
  providerId: null,
  model: null,
  systemPrompt: '',
  params: {},
  webSearch: false,
  vision: true,
})

const draft = ref<Workspace>(blank())

watch(open, (isOpen) => {
  const w = props.workspace
  if (isOpen) draft.value = w ? { ...w, params: { ...w.params } } : blank()
})

async function submit() {
  await settings.saveWorkspace({ ...draft.value, name: draft.value.name.trim() })
  open.value = false
}
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent class="max-h-[90svh] overflow-y-auto sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>{{ workspace ? 'Edit workspace' : 'New workspace' }}</DialogTitle>
      </DialogHeader>
      <form class="flex flex-col gap-5" @submit.prevent="submit().catch(reportError)">
        <div class="flex flex-col gap-2">
          <Label for="ws-name">Name</Label>
          <Input id="ws-name" v-model="draft.name" />
        </div>
        <div class="flex items-center justify-between gap-4">
          <Label>Model</Label>
          <ModelPicker
            :provider-id="draft.providerId"
            :model="draft.model"
            @change="(providerId, model) => Object.assign(draft, { providerId, model })"
          />
        </div>
        <div class="flex flex-col gap-2">
          <Label for="ws-prompt">System prompt</Label>
          <Textarea id="ws-prompt" v-model="draft.systemPrompt" class="max-h-72 min-h-28" />
        </div>
        <ParamsFields v-model="draft.params" />
        <div class="flex flex-col gap-3">
          <Label class="justify-between">
            Web search
            <Switch v-model="draft.webSearch" />
          </Label>
          <Label class="justify-between">
            Images
            <Switch v-model="draft.vision" />
          </Label>
        </div>
        <DialogFooter>
          <Button type="submit" :disabled="!draft.name.trim()">Save</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
