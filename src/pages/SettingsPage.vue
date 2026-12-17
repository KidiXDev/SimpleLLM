<script setup lang="ts">
import { CheckIcon, PencilIcon, PlusIcon, RefreshCwIcon, Trash2Icon } from '@lucide/vue'
import { ref } from 'vue'
import { toast } from 'vue-sonner'

import PageHeader from '@/components/PageHeader.vue'
import MochiPet from '@/components/pet/MochiPet.vue'
import PixelPet from '@/components/pet/PixelPet.vue'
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { reportError } from '@/lib/notify'
import { newId, type Persona, type Provider } from '@/lib/types'
import { useSettings, type Mascot } from '@/stores/settings'

const settings = useSettings()

const MASCOTS: { value: Mascot; label: string }[] = [
  { value: 'mochi', label: 'Mochi' },
  { value: 'pixel', label: 'Pip' },
]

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
  <div class="flex h-full min-w-0 flex-col">
    <PageHeader><h1 class="font-semibold">Settings</h1></PageHeader>
    <div class="flex-1 overflow-y-auto">
      <Tabs default-value="providers" class="mx-auto w-full max-w-3xl gap-6 px-6 pt-2 pb-10">
        <TabsList>
          <TabsTrigger value="providers">Providers</TabsTrigger>
          <TabsTrigger value="search">Web search</TabsTrigger>
          <TabsTrigger value="personas">Personas</TabsTrigger>
          <TabsTrigger value="presets">Presets</TabsTrigger>
          <TabsTrigger value="appearance">Appearance</TabsTrigger>
        </TabsList>

        <TabsContent value="providers" class="flex flex-col gap-4">
          <div class="flex items-center justify-between">
            <p class="text-sm text-muted-foreground">OpenAI-compatible APIs</p>
            <Button size="sm" class="press rounded-lg" @click="openProvider()"
              ><PlusIcon /> Add provider</Button
            >
          </div>
          <Card v-for="p in settings.providers" :key="p.id" class="animate-rise">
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

        <TabsContent value="appearance" class="flex flex-col gap-3">
          <h2 class="text-sm font-medium">Mascot</h2>
          <div role="radiogroup" aria-label="Mascot" class="grid grid-cols-2 gap-4">
            <button
              v-for="m in MASCOTS"
              :key="m.value"
              type="button"
              role="radio"
              :aria-checked="settings.prefs.mascot === m.value"
              class="group flex flex-col items-center gap-3 rounded-2xl border bg-card p-5 transition-[border-color,box-shadow,transform] duration-300 ease-out-expo hover:-translate-y-0.5 aria-checked:border-primary aria-checked:shadow-(--lift)"
              @click="settings.savePrefs({ mascot: m.value }).catch(reportError)"
            >
              <div class="grid h-32 w-full place-items-center rounded-xl bg-muted">
                <div
                  v-if="m.value === 'pixel'"
                  class="lcd-dots rounded-xl p-3 text-lcd-ink shadow-[inset_0_2px_6px_oklch(0_0_0/0.22)]"
                >
                  <PixelPet class="w-[88px]" />
                </div>
                <MochiPet v-else class="w-28" />
              </div>
              <span class="flex w-full items-center justify-between text-sm font-medium">
                {{ m.label }}
                <CheckIcon
                  class="size-4 text-primary opacity-0 transition-opacity group-aria-checked:opacity-100"
                />
              </span>
            </button>
          </div>
        </TabsContent>
      </Tabs>
    </div>
    <ProviderDialog v-model:open="dialogOpen" :provider="editing" />
  </div>
</template>
