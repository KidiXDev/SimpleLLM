<script setup lang="ts">
import {
  ArchiveRestoreIcon,
  BoxIcon,
  CheckIcon,
  FileUpIcon,
  GlobeIcon,
  HardDriveDownloadIcon,
  InfoIcon,
  MessagesSquareIcon,
  PuzzleIcon,
  MonitorIcon,
  MoonIcon,
  PaletteIcon,
  PencilIcon,
  PlusIcon,
  RefreshCwIcon,
  ServerIcon,
  SlashIcon,
  StarIcon,
  SunIcon,
  Trash2Icon,
  UserRoundIcon,
} from '@lucide/vue'
import { useColorMode } from '@vueuse/core'
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { toast } from 'vue-sonner'

import ContextActions from '@/components/ContextActions.vue'
import DropdownActions from '@/components/DropdownActions.vue'
import PageHeader from '@/components/PageHeader.vue'
import MochiPet from '@/components/pet/MochiPet.vue'
import PixelPet from '@/components/pet/PixelPet.vue'
import Segmented from '@/components/Segmented.vue'
import AboutSection from '@/components/settings/AboutSection.vue'
import ArchivedChats from '@/components/settings/ArchivedChats.vue'
import KeylessRows from '@/components/settings/KeylessRows.vue'
import PluginsSection from '@/components/settings/PluginsSection.vue'
import PromptsSection from '@/components/settings/PromptsSection.vue'
import ProviderDialog from '@/components/settings/ProviderDialog.vue'
import SearxngRow from '@/components/settings/SearxngRow.vue'
import WorkspacesSection from '@/components/settings/WorkspacesSection.vue'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import type { Action } from '@/lib/actions'
import { createBackup, restoreBackup } from '@/lib/backup'
import { importChats } from '@/lib/exports'
import { pickFiles, saveFile } from '@/lib/files'
import { reportError } from '@/lib/notify'
import { newId, providerModelIds, type Persona, type Provider } from '@/lib/types'
import {
  CHAT_WIDTHS,
  REASONING_VIEWS,
  MIN_CONTEXT_TOKENS,
  useSettings,
  type Mascot,
  type SearchProvider,
} from '@/stores/settings'

const settings = useSettings()
const router = useRouter()
const { store: theme } = useColorMode()

const SECTIONS = [
  { id: 'providers', label: 'Providers', icon: ServerIcon },
  { id: 'search', label: 'Web search', icon: GlobeIcon },
  { id: 'personas', label: 'Personas', icon: UserRoundIcon },
  { id: 'workspaces', label: 'Workspaces', icon: BoxIcon },
  { id: 'prompts', label: 'Prompts', icon: SlashIcon },
  { id: 'chats', label: 'Chats', icon: MessagesSquareIcon },
  { id: 'plugins', label: 'Plugins', icon: PuzzleIcon },
  { id: 'appearance', label: 'Appearance', icon: PaletteIcon },
  { id: 'about', label: 'About', icon: InfoIcon },
] as const

const MASCOTS: { value: Mascot; label: string }[] = [
  { value: 'mochi', label: 'Mochi' },
  { value: 'pixel', label: 'Pip' },
]

const SEARCH_PROVIDERS: { value: SearchProvider; label: string }[] = [
  { value: 'keyless', label: 'Keyless' },
  { value: 'firecrawl', label: 'Firecrawl' },
  { value: 'searxng', label: 'SearXNG' },
]

const THEMES = [
  { value: 'light', icon: SunIcon, label: 'Light' },
  { value: 'dark', icon: MoonIcon, label: 'Dark' },
  { value: 'auto', icon: MonitorIcon, label: 'System' },
] as const

const section = ref<(typeof SECTIONS)[number]['id']>('providers')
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

function providerActions(p: Provider): Action[] {
  return [
    { label: 'Edit', icon: PencilIcon, run: () => openProvider(p) },
    { label: 'Refresh models', icon: RefreshCwIcon, run: () => refresh(p.id) },
    {
      label: 'Make default',
      icon: StarIcon,
      disabled: settings.defaultProvider?.id === p.id,
      run: () => settings.savePrefs({ defaultProviderId: p.id, defaultModel: null }),
    },
    {
      label: 'Delete',
      icon: Trash2Icon,
      destructive: true,
      separated: true,
      run: () => settings.removeProvider(p.id),
    },
  ]
}

async function saveFirecrawl() {
  await settings.setFirecrawlKey(firecrawlKey.value.trim())
  firecrawlKey.value = ''
  toast.success('Saved')
}

const savePersona = (p: Persona) => settings.savePersona(p).catch(reportError)

const restoreOpen = ref(false)

function saveContextTokens(raw: string) {
  const value = Math.round(Number(raw))
  if (value >= MIN_CONTEXT_TOKENS) settings.savePrefs({ contextTokens: value }).catch(reportError)
}

function importChat() {
  importChats()
    .then((c) => c && router.push(`/c/${c.id}`))
    .catch(reportError)
}

async function runBackUp() {
  const date = new Date().toISOString().slice(0, 10)
  if (await saveFile(`simplellm-backup-${date}.zip`, await createBackup(), 'zip')) {
    toast.success('Backup saved')
  }
}

const backUp = () => runBackUp().catch(reportError)

async function runRestore() {
  const [file] = await pickFiles('.zip')
  if (!file) return
  await restoreBackup(new Uint8Array(await file.arrayBuffer()))
  window.location.reload()
}

const restore = () => runRestore().catch(reportError)
</script>

<template>
  <div class="flex h-full min-w-0 flex-col">
    <PageHeader><h1 class="font-semibold">Settings</h1></PageHeader>

    <div class="min-h-0 flex-1 overflow-y-auto">
      <div class="container mx-auto flex flex-col gap-4 px-6 pb-12 lg:flex-row lg:gap-10">
        <nav
          aria-label="Settings"
          class="-mx-3 flex shrink-0 gap-1 overflow-x-auto px-3 lg:sticky lg:top-2 lg:mx-0 lg:w-52 lg:flex-col lg:self-start lg:overflow-visible lg:px-0 lg:pt-2"
        >
          <button
            v-for="s in SECTIONS"
            :key="s.id"
            type="button"
            :aria-current="section === s.id ? 'page' : undefined"
            class="flex h-9 shrink-0 items-center gap-2.5 rounded-lg px-3 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground aria-[current=page]:bg-accent aria-[current=page]:font-medium aria-[current=page]:text-foreground [&_svg]:size-4"
            @click="section = s.id"
          >
            <component :is="s.icon" />
            <span class="flex-1 text-left">{{ s.label }}</span>
            <span
              v-if="s.id === 'providers' && settings.providers.length"
              class="text-xs text-muted-foreground tabular-nums"
              >{{ settings.providers.length }}</span
            >
          </button>
        </nav>

        <Transition name="section" mode="out-in">
          <section :key="section" class="flex min-w-0 flex-1 flex-col gap-5 pt-2">
            <template v-if="section === 'providers'">
              <header class="flex min-h-9 items-center justify-between gap-4">
                <h2 class="text-xl font-semibold tracking-tight">Providers</h2>
                <Button size="sm" class="press rounded-lg" @click="openProvider()">
                  <PlusIcon /> Add provider
                </Button>
              </header>
              <div
                v-if="settings.providers.length"
                class="divide-y overflow-hidden rounded-2xl border bg-card"
              >
                <ContextActions
                  v-for="p in settings.providers"
                  :key="p.id"
                  :actions="providerActions(p)"
                >
                  <div class="flex items-center gap-3 px-4 py-3.5">
                    <span
                      class="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/15 text-base font-semibold text-foreground"
                      aria-hidden="true"
                    >
                      {{ p.name.slice(0, 1).toUpperCase() }}
                    </span>
                    <div class="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span class="flex items-center gap-2 text-sm font-medium">
                        <span class="truncate">{{ p.name }}</span>
                        <span
                          v-if="settings.defaultProvider?.id === p.id"
                          class="rounded-full bg-primary/20 px-2 py-0.5 text-[0.6875rem] font-medium"
                          >Default</span
                        >
                      </span>
                      <span class="truncate text-xs text-muted-foreground">
                        {{ p.baseUrl }} · {{ providerModelIds(p).length }} models
                      </span>
                    </div>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label="Refresh models"
                      :disabled="refreshing === p.id"
                      @click="refresh(p.id)"
                    >
                      <RefreshCwIcon :class="refreshing === p.id && 'animate-spin'" />
                    </Button>
                    <DropdownActions :actions="providerActions(p)" label="Provider actions" />
                  </div>
                </ContextActions>
              </div>
              <div
                v-else
                class="flex flex-col items-center gap-3 rounded-2xl border border-dashed px-6 py-10 text-center"
              >
                <p class="text-sm text-muted-foreground">No providers yet</p>
                <Button size="sm" variant="outline" class="rounded-lg" @click="openProvider()">
                  <PlusIcon /> Add provider
                </Button>
              </div>
            </template>

            <template v-else-if="section === 'search'">
              <header class="flex min-h-9 items-center gap-3">
                <h2 class="text-xl font-semibold tracking-tight">Web search</h2>
                <span
                  v-if="settings.prefs.searchProvider === 'firecrawl'"
                  class="rounded-full px-2 py-0.5 text-[0.6875rem] font-medium"
                  :class="
                    settings.hasFirecrawlKey ? 'bg-primary/20' : 'bg-muted text-muted-foreground'
                  "
                >
                  {{ settings.hasFirecrawlKey ? 'On' : 'Off' }}
                </span>
              </header>
              <div class="divide-y rounded-2xl border bg-card">
                <div class="flex items-center justify-between gap-4 px-4 py-3.5">
                  <span class="text-sm font-medium">Provider</span>
                  <Segmented
                    :model-value="settings.prefs.searchProvider"
                    :options="SEARCH_PROVIDERS"
                    label="Provider"
                    @update:model-value="
                      settings.savePrefs({ searchProvider: $event }).catch(reportError)
                    "
                  />
                </div>
                <KeylessRows v-if="settings.prefs.searchProvider === 'keyless'" />
                <SearxngRow v-else-if="settings.prefs.searchProvider === 'searxng'" />
                <template v-else>
                  <label
                    class="flex flex-col gap-2 px-4 py-3.5 sm:flex-row sm:items-center sm:gap-4"
                  >
                    <span class="text-sm font-medium sm:w-32">Firecrawl URL</span>
                    <Input
                      :model-value="settings.prefs.firecrawlUrl"
                      class="flex-1"
                      @change="
                        settings
                          .savePrefs({
                            firecrawlUrl: ($event.target as HTMLInputElement).value.trim(),
                          })
                          .catch(reportError)
                      "
                    />
                  </label>
                  <form
                    class="flex flex-col gap-2 px-4 py-3.5 sm:flex-row sm:items-center sm:gap-4"
                    @submit.prevent="saveFirecrawl().catch(reportError)"
                  >
                    <label for="fc-key" class="text-sm font-medium sm:w-32">API key</label>
                    <div class="flex flex-1 gap-2">
                      <Input
                        id="fc-key"
                        v-model="firecrawlKey"
                        type="password"
                        autocomplete="off"
                        class="flex-1"
                        :placeholder="settings.hasFirecrawlKey ? 'Saved' : 'fc-…'"
                      />
                      <Button
                        type="submit"
                        class="press rounded-lg"
                        :disabled="!firecrawlKey.trim()"
                      >
                        Save
                      </Button>
                      <Button
                        v-if="settings.hasFirecrawlKey"
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label="Remove key"
                        @click="settings.setFirecrawlKey('').catch(reportError)"
                      >
                        <Trash2Icon />
                      </Button>
                    </div>
                  </form>
                </template>
              </div>
            </template>

            <template v-else-if="section === 'personas'">
              <header class="flex min-h-9 items-center justify-between gap-4">
                <h2 class="text-xl font-semibold tracking-tight">Personas</h2>
                <Button
                  size="sm"
                  class="press rounded-lg"
                  @click="savePersona({ id: newId(), name: 'New persona', description: '' })"
                >
                  <PlusIcon /> Add persona
                </Button>
              </header>
              <div
                class="flex items-center justify-between gap-4 rounded-2xl border bg-card px-4 py-3.5"
              >
                <span class="text-sm font-medium">Default persona</span>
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
              <TransitionGroup tag="div" name="list" class="flex flex-col gap-3">
                <div
                  v-for="p in settings.personas"
                  :key="p.id"
                  class="flex flex-col gap-2 rounded-2xl border bg-card p-3"
                >
                  <div class="flex items-center gap-2">
                    <span
                      class="grid size-8 shrink-0 place-items-center rounded-lg bg-accent text-sm font-semibold"
                      aria-hidden="true"
                      >{{ p.name.slice(0, 1).toUpperCase() }}</span
                    >
                    <Input
                      :model-value="p.name"
                      aria-label="Name"
                      class="h-8 border-transparent bg-transparent font-medium shadow-none hover:border-input focus-visible:border-input"
                      @change="
                        savePersona({ ...p, name: ($event.target as HTMLInputElement).value })
                      "
                    />
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label="Delete persona"
                      @click="settings.removePersona(p.id).catch(reportError)"
                    >
                      <Trash2Icon />
                    </Button>
                  </div>
                  <Textarea
                    :model-value="p.description"
                    placeholder="Description"
                    class="min-h-20"
                    @change="
                      savePersona({
                        ...p,
                        description: ($event.target as HTMLTextAreaElement).value,
                      })
                    "
                  />
                </div>
              </TransitionGroup>
            </template>

            <template v-else-if="section === 'workspaces'">
              <WorkspacesSection />
            </template>

            <template v-else-if="section === 'prompts'">
              <PromptsSection />
            </template>

            <template v-else-if="section === 'plugins'">
              <PluginsSection />
            </template>

            <template v-else-if="section === 'chats'">
              <header class="flex min-h-9 items-center">
                <h2 class="text-xl font-semibold tracking-tight">Chats</h2>
              </header>
              <div class="divide-y rounded-2xl border bg-card">
                <label class="flex items-center justify-between gap-4 px-4 py-3.5">
                  <span class="text-sm font-medium">Fallback context limit</span>
                  <InputGroup class="w-44">
                    <InputGroupInput
                      type="number"
                      :min="MIN_CONTEXT_TOKENS"
                      :step="1024"
                      :model-value="settings.prefs.contextTokens"
                      @change="saveContextTokens(($event.target as HTMLInputElement).value)"
                    />
                    <InputGroupAddon align="inline-end">tokens</InputGroupAddon>
                  </InputGroup>
                </label>
                <div class="flex items-center justify-between gap-4 px-4 py-3.5">
                  <span class="text-sm font-medium">Import chat</span>
                  <Button size="sm" variant="outline" class="rounded-lg" @click="importChat">
                    <FileUpIcon /> Import
                  </Button>
                </div>
              </div>
              <div class="flex flex-col gap-2">
                <div class="divide-y rounded-2xl border bg-card">
                  <div class="flex items-center justify-between gap-4 px-4 py-3.5">
                    <span class="text-sm font-medium">Backup</span>
                    <div class="flex gap-2">
                      <Button size="sm" variant="outline" class="rounded-lg" @click="backUp">
                        <HardDriveDownloadIcon /> Back up
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        class="rounded-lg"
                        @click="restoreOpen = true"
                      >
                        <ArchiveRestoreIcon /> Restore
                      </Button>
                    </div>
                  </div>
                </div>
                <p class="px-1 text-xs text-muted-foreground">API keys are not included.</p>
              </div>
              <ArchivedChats />
            </template>

            <template v-else-if="section === 'about'">
              <AboutSection />
            </template>

            <template v-else>
              <header class="flex min-h-9 items-center">
                <h2 class="text-xl font-semibold tracking-tight">Appearance</h2>
              </header>
              <div class="flex flex-col gap-3">
                <h3 class="text-sm font-medium">Mascot</h3>
                <div role="radiogroup" aria-label="Mascot" class="grid grid-cols-2 gap-4">
                  <button
                    v-for="m in MASCOTS"
                    :key="m.value"
                    type="button"
                    role="radio"
                    :aria-checked="settings.prefs.mascot === m.value"
                    class="group flex flex-col items-center gap-3 rounded-2xl border bg-card p-4 transition-[border-color,box-shadow,transform] duration-300 ease-out-expo hover:-translate-y-0.5 aria-checked:border-primary aria-checked:shadow-(--lift)"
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
                    <span class="flex w-full items-center justify-between px-1 text-sm font-medium">
                      {{ m.label }}
                      <CheckIcon
                        class="size-4 text-primary opacity-0 transition-opacity group-aria-checked:opacity-100"
                      />
                    </span>
                  </button>
                </div>
              </div>
              <div
                class="flex items-center justify-between gap-4 rounded-2xl border bg-card px-4 py-3.5"
              >
                <span class="text-sm font-medium">Theme</span>
                <Segmented v-model="theme" :options="THEMES" label="Theme" />
              </div>
              <div
                class="flex items-center justify-between gap-4 rounded-2xl border bg-card px-4 py-3.5"
              >
                <span class="text-sm font-medium">Chat width</span>
                <Segmented
                  :model-value="settings.prefs.chatWidth"
                  :options="CHAT_WIDTHS"
                  label="Chat width"
                  @update:model-value="settings.savePrefs({ chatWidth: $event }).catch(reportError)"
                />
              </div>
              <div
                class="flex items-center justify-between gap-4 rounded-2xl border bg-card px-4 py-3.5"
              >
                <span class="text-sm font-medium">Reasoning display</span>
                <Segmented
                  :model-value="settings.prefs.reasoningView"
                  :options="REASONING_VIEWS"
                  label="Reasoning display"
                  @update:model-value="
                    settings.savePrefs({ reasoningView: $event }).catch(reportError)
                  "
                />
              </div>
            </template>
          </section>
        </Transition>
      </div>
    </div>
    <ProviderDialog v-model:open="dialogOpen" :provider="editing" />
    <AlertDialog v-model:open="restoreOpen">
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Restore a backup?</AlertDialogTitle>
          <AlertDialogDescription>
            Items that also exist here are replaced by the backup's version.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction @click="restore">Choose backup</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
</template>
