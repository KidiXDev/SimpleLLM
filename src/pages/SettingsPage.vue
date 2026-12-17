<script setup lang="ts">
import { PencilIcon, PlusIcon, RefreshCwIcon, Trash2Icon } from '@lucide/vue'
import { ref } from 'vue'
import { toast } from 'vue-sonner'

import ProviderDialog from '@/components/settings/ProviderDialog.vue'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { SidebarTrigger } from '@/components/ui/sidebar'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { reportError } from '@/lib/notify'
import { newId, type Persona, type Provider } from '@/lib/types'
import { useSettings } from '@/stores/settings'

const settings = useSettings()

const dialogOpen = ref(false)
const editing = ref<Provider>()
const refreshing = ref<string>()
const firecrawlKey = ref('')

function openProvider(provider?: Provider) {
  editing.value = provider
  dialogOpen.value = true
}

async function refresh(id: string) {
  refreshing.value = id
  try {
    await settings.refreshModels(id)
    toast.success('Models updated')
  } catch (e) {
    reportError(e)
  } finally {
    refreshing.value = undefined
  }
}

async function saveFirecrawl() {
  await settings.setFirecrawlKey(firecrawlKey.value.trim())
  firecrawlKey.value = ''
  toast.success('Saved')
}

const savePersona = (p: Persona) => settings.savePersona(p).catch(reportError)
</script>

<template>
  <div class="flex h-svh min-w-0 flex-col">
    <header class="flex h-12 shrink-0 items-center gap-2 border-b px-2">
      <SidebarTrigger />
      <h1 class="font-medium">Settings</h1>
    </header>
    <div class="flex-1 overflow-y-auto">
      <Tabs default-value="providers" class="mx-auto w-full max-w-3xl gap-6 p-6">
        <TabsList>
          <TabsTrigger value="providers">Providers</TabsTrigger>
          <TabsTrigger value="search">Web search</TabsTrigger>
          <TabsTrigger value="personas">Personas</TabsTrigger>
          <TabsTrigger value="presets">Presets</TabsTrigger>
        </TabsList>

        <TabsContent value="providers" class="flex flex-col gap-4">
          <div class="flex items-center justify-between">
            <p class="text-sm text-muted-foreground">OpenAI-compatible APIs</p>
            <Button size="sm" @click="openProvider()"><PlusIcon /> Add provider</Button>
          </div>
          <Card v-for="p in settings.providers" :key="p.id">
            <CardHeader class="flex flex-row items-start justify-between gap-4">
              <div class="flex min-w-0 flex-col gap-1">
                <CardTitle class="flex items-center gap-2">
                  {{ p.name }}
                  <Badge v-if="settings.defaultProvider?.id === p.id" variant="secondary">
                    Default
                  </Badge>
                </CardTitle>
                <CardDescription class="truncate">{{ p.baseUrl }}</CardDescription>
              </div>
              <div class="flex shrink-0 gap-1">
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label="Refresh models"
                  :disabled="refreshing === p.id"
                  @click="refresh(p.id)"
                >
                  <RefreshCwIcon :class="refreshing === p.id && 'animate-spin'" />
                </Button>
                <Button size="icon-sm" variant="ghost" aria-label="Edit" @click="openProvider(p)">
                  <PencilIcon />
                </Button>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label="Delete"
                  @click="settings.removeProvider(p.id).catch(reportError)"
                >
                  <Trash2Icon />
                </Button>
              </div>
            </CardHeader>
            <CardContent
              class="flex items-center justify-between gap-4 text-sm text-muted-foreground"
            >
              <span>{{ p.models.length }} models</span>
              <Button
                v-if="settings.defaultProvider?.id !== p.id"
                size="sm"
                variant="outline"
                @click="
                  settings
                    .savePrefs({ defaultProviderId: p.id, defaultModel: null })
                    .catch(reportError)
                "
              >
                Make default
              </Button>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="search">
          <Card>
            <CardHeader>
              <CardTitle>Firecrawl</CardTitle>
              <CardDescription>Used when web search is on in a chat.</CardDescription>
            </CardHeader>
            <CardContent class="flex flex-col gap-4">
              <div class="flex flex-col gap-2">
                <Label for="fc-url">API URL</Label>
                <Input
                  id="fc-url"
                  :model-value="settings.prefs.firecrawlUrl"
                  @change="
                    settings
                      .savePrefs({ firecrawlUrl: ($event.target as HTMLInputElement).value.trim() })
                      .catch(reportError)
                  "
                />
              </div>
              <form
                class="flex flex-col gap-2"
                @submit.prevent="saveFirecrawl().catch(reportError)"
              >
                <Label for="fc-key">API key</Label>
                <div class="flex gap-2">
                  <Input
                    id="fc-key"
                    v-model="firecrawlKey"
                    type="password"
                    autocomplete="off"
                    :placeholder="settings.hasFirecrawlKey ? 'Saved' : 'fc-…'"
                  />
                  <Button type="submit" :disabled="!firecrawlKey.trim()">Save</Button>
                  <Button
                    v-if="settings.hasFirecrawlKey"
                    type="button"
                    variant="outline"
                    @click="settings.setFirecrawlKey('').catch(reportError)"
                  >
                    Remove
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="personas" class="flex flex-col gap-4">
          <div class="flex items-center justify-between gap-4">
            <div class="flex items-center gap-2">
              <Label>Default</Label>
              <Select
                :model-value="settings.prefs.defaultPersonaId ?? 'none'"
                @update:model-value="
                  settings
                    .savePrefs({ defaultPersonaId: $event === 'none' ? null : String($event) })
                    .catch(reportError)
                "
              >
                <SelectTrigger size="sm" class="w-48"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">User</SelectItem>
                  <SelectItem v-for="p in settings.personas" :key="p.id" :value="p.id">
                    {{ p.name }}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
            <Button
              size="sm"
              @click="savePersona({ id: newId(), name: 'New persona', description: '' })"
            >
              <PlusIcon /> Add persona
            </Button>
          </div>
          <Card v-for="p in settings.personas" :key="p.id">
            <CardContent class="flex flex-col gap-3">
              <div class="flex gap-2">
                <Input
                  :model-value="p.name"
                  aria-label="Name"
                  @change="savePersona({ ...p, name: ($event.target as HTMLInputElement).value })"
                />
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label="Delete"
                  @click="settings.removePersona(p.id).catch(reportError)"
                >
                  <Trash2Icon />
                </Button>
              </div>
              <Textarea
                :model-value="p.description"
                placeholder="Description"
                @change="
                  savePersona({ ...p, description: ($event.target as HTMLTextAreaElement).value })
                "
              />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="presets" class="flex flex-col gap-2">
          <p v-if="!settings.presets.length" class="text-sm text-muted-foreground">
            Save presets from a chat's settings.
          </p>
          <div
            v-for="p in settings.presets"
            :key="p.id"
            class="flex items-center justify-between rounded-lg border px-4 py-2 text-sm"
          >
            <span class="truncate">{{ p.name }}</span>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label="Delete"
              @click="settings.removePreset(p.id).catch(reportError)"
            >
              <Trash2Icon />
            </Button>
          </div>
        </TabsContent>
      </Tabs>
    </div>
    <ProviderDialog v-model:open="dialogOpen" :provider="editing" />
  </div>
</template>
