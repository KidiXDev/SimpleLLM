<script setup lang="ts">
import { ref, watch } from 'vue'
import { toast } from 'vue-sonner'

import OptionsFields from '@/components/chat/OptionsFields.vue'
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { errorText, reportError } from '@/lib/notify'
import { DEFAULT_CHAT_PROMPT } from '@/lib/prompt'
import { unsetOptions, type Provider } from '@/lib/types'
import { useSettings } from '@/stores/settings'

const props = defineProps<{ provider?: Provider | undefined }>()
const open = defineModel<boolean>('open', { required: true })

const settings = useSettings()
const name = ref('')
const baseUrl = ref('')
const apiKey = ref('')
const modelId = ref('')
const headers = ref('')
const defaults = ref(unsetOptions())
const saving = ref(false)

watch(open, (isOpen) => {
  if (!isOpen) return
  name.value = props.provider?.name ?? ''
  baseUrl.value = props.provider?.baseUrl ?? 'https://api.openai.com/v1'
  apiKey.value = ''
  modelId.value = props.provider?.modelId ?? ''
  headers.value = Object.entries(props.provider?.headers ?? {})
    .map(([k, v]) => `${k}: ${v}`)
    .join('\n')
  defaults.value = { ...unsetOptions(), ...props.provider?.defaults }
})

function parseHeaders(text: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const line of text.split('\n')) {
    const i = line.indexOf(':')
    if (i > 0) out[line.slice(0, i).trim()] = line.slice(i + 1).trim()
  }
  return out
}

async function submit() {
  saving.value = true
  try {
    const url = new URL(baseUrl.value.trim()).toString().replace(/\/+$/, '')
    const key = apiKey.value.trim()
    const manualModel = modelId.value.trim() || null
    const known = props.provider?.baseUrl === url ? props.provider : undefined
    const provider = await settings.saveProvider(
      {
        ...(props.provider ? { id: props.provider.id } : {}),
        name: name.value.trim(),
        baseUrl: url,
        headers: parseHeaders(headers.value),
        models: known?.models ?? [],
        contextLimits: known?.contextLimits ?? {},
        modelId: manualModel,
        defaults: defaults.value,
      },
      props.provider && !key ? undefined : key,
    )
    open.value = false
    if (!manualModel) {
      try {
        await settings.refreshModels(provider.id)
      } catch (error) {
        toast.warning('Provider saved. Model discovery failed.', {
          description: `${errorText(error)}. Enter a Model ID to configure a model manually.`,
        })
        return
      }
    }
    toast.success('Provider saved')
  } catch (e) {
    reportError(e)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent class="sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>{{ provider ? 'Edit provider' : 'Add provider' }}</DialogTitle>
      </DialogHeader>
      <form class="flex flex-col gap-4" @submit.prevent="submit">
        <Tabs default-value="connection" class="gap-4">
          <TabsList class="w-full">
            <TabsTrigger value="connection">Connection</TabsTrigger>
            <TabsTrigger value="defaults">Chat defaults</TabsTrigger>
          </TabsList>
          <TabsContent value="connection" class="flex flex-col gap-4">
            <div class="flex flex-col gap-2">
              <Label for="p-name">Name</Label>
              <Input id="p-name" v-model="name" required placeholder="OpenAI" />
            </div>
            <div class="flex flex-col gap-2">
              <Label for="p-url">Base URL</Label>
              <Input
                id="p-url"
                v-model="baseUrl"
                required
                placeholder="https://api.openai.com/v1"
              />
            </div>
            <div class="flex flex-col gap-2">
              <Label for="p-key">API key</Label>
              <Input
                id="p-key"
                v-model="apiKey"
                type="password"
                autocomplete="off"
                :placeholder="provider ? 'Unchanged' : 'Optional'"
              />
            </div>
            <div class="flex flex-col gap-2">
              <Label for="p-model">Model ID</Label>
              <Input
                id="p-model"
                v-model="modelId"
                placeholder="Optional, discover models automatically"
              />
            </div>
            <div class="flex flex-col gap-2">
              <Label for="p-headers">Extra headers</Label>
              <Textarea
                id="p-headers"
                v-model="headers"
                placeholder="Header-Name: value"
                class="font-mono text-xs"
              />
            </div>
          </TabsContent>
          <TabsContent value="defaults">
            <OptionsFields
              :options="defaults"
              :inherited="{}"
              auto-compact
              :prompt-placeholder="DEFAULT_CHAT_PROMPT"
              @update="Object.assign(defaults, $event)"
            />
          </TabsContent>
        </Tabs>
        <DialogFooter>
          <Button type="submit" :disabled="saving || !name.trim() || !baseUrl.trim()">Save</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
