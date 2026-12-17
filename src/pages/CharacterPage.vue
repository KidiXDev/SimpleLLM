<script setup lang="ts">
import {
  ChevronRightIcon,
  DownloadIcon,
  ImageIcon,
  MessageSquarePlusIcon,
  PlusIcon,
  Trash2Icon,
  XIcon,
} from '@lucide/vue'
import { useFileDialog } from '@vueuse/core'
import { ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { toast } from 'vue-sonner'

import PageHeader from '@/components/PageHeader.vue'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { type CardData, type CardV3, type LoreEntry } from '@/lib/cards/card'
import { exportCard } from '@/lib/exports'
import { readAsDataUrl } from '@/lib/files'
import { reportError } from '@/lib/notify'
import { getCharacterAvatar, useCharacters } from '@/stores/characters'
import { useChats } from '@/stores/chats'

const props = defineProps<{ id: string }>()

const router = useRouter()
const characters = useCharacters()
const chats = useChats()

const card = ref<CardV3>()
const avatar = ref<string | null>(null)

watch(
  () => props.id,
  async (id, _, onCleanup) => {
    let stale = false
    onCleanup(() => {
      stale = true
    })
    card.value = undefined
    avatar.value = null
    const c = characters.byId(id)
    if (!c) {
      await router.replace('/characters')
      return
    }
    try {
      const image = await getCharacterAvatar(id)
      if (stale) return
      avatar.value = image
      card.value = JSON.parse(JSON.stringify(c.card)) as CardV3
    } catch (error) {
      if (stale) return
      reportError(error)
      await router.replace('/characters')
    }
  },
  { immediate: true },
)

type TextKey =
  | 'description'
  | 'personality'
  | 'scenario'
  | 'first_mes'
  | 'mes_example'
  | 'system_prompt'
  | 'post_history_instructions'
  | 'creator_notes'

const MAIN_FIELDS: { key: TextKey; label: string; rows: number }[] = [
  { key: 'description', label: 'Description', rows: 8 },
  { key: 'personality', label: 'Personality', rows: 3 },
  { key: 'scenario', label: 'Scenario', rows: 3 },
  { key: 'first_mes', label: 'First message', rows: 6 },
  { key: 'mes_example', label: 'Example dialogue', rows: 6 },
]
const PROMPT_FIELDS: { key: TextKey; label: string; rows: number }[] = [
  { key: 'system_prompt', label: 'System prompt', rows: 4 },
  { key: 'post_history_instructions', label: 'Post-history instructions', rows: 3 },
  { key: 'creator_notes', label: "Creator's notes", rows: 4 },
]

const { open: pickAvatar, onChange } = useFileDialog({ accept: 'image/*', multiple: false })
onChange(async (files) => {
  const file = files?.[0]
  if (file) avatar.value = await readAsDataUrl(file)
})

const csv = (text: string) =>
  text
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)

function addEntry(data: CardData) {
  data.character_book ??= { extensions: {}, entries: [] }
  const entry: LoreEntry = {
    keys: [],
    content: '',
    enabled: true,
    insertion_order: data.character_book.entries.length,
    extensions: {},
  }
  data.character_book.entries.push(entry)
}

async function save() {
  if (!card.value) return
  await characters.save({ id: props.id, card: card.value, avatar: avatar.value })
  toast.success('Saved')
}

async function exportAs(format: 'png' | 'json') {
  if (card.value) await exportCard(card.value, avatar.value, format)
}

async function startChat() {
  await save()
  const c = chats.create({ characterId: props.id })
  await router.push(`/c/${c.id}`)
}

async function remove() {
  await chats.removeCharacter(props.id)
  await router.replace('/characters')
}
</script>

<template>
  <div v-if="card" class="flex h-full min-w-0 flex-col">
    <PageHeader>
      <RouterLink to="/characters" class="text-sm text-muted-foreground hover:text-foreground">
        Characters
      </RouterLink>
      <ChevronRightIcon class="size-3.5 text-muted-foreground" />
      <h1 class="truncate font-semibold">{{ card.data.name || 'Untitled' }}</h1>
      <div class="ml-auto flex items-center gap-1">
        <AlertDialog>
          <AlertDialogTrigger as-child>
            <Button size="icon-sm" variant="ghost" aria-label="Delete"><Trash2Icon /></Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete {{ card.data.name }}?</AlertDialogTitle>
              <AlertDialogDescription>Its chats will lose this character.</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction variant="destructive" @click="remove().catch(reportError)">
                Delete
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
        <DropdownMenu>
          <DropdownMenuTrigger as-child>
            <Button size="sm" variant="ghost"><DownloadIcon /> Export</Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem @select="exportAs('png').catch(reportError)"
              >PNG (V2 + V3)</DropdownMenuItem
            >
            <DropdownMenuItem @select="exportAs('json').catch(reportError)"
              >JSON (V3)</DropdownMenuItem
            >
          </DropdownMenuContent>
        </DropdownMenu>
        <Button
          size="sm"
          variant="outline"
          class="rounded-lg"
          @click="startChat().catch(reportError)"
        >
          <MessageSquarePlusIcon /> Chat
        </Button>
        <Button size="sm" class="press rounded-lg" @click="save().catch(reportError)">Save</Button>
      </div>
    </PageHeader>

    <div class="flex-1 overflow-y-auto">
      <div class="mx-auto flex w-full max-w-4xl flex-col gap-8 px-6 pt-2 pb-10 md:flex-row">
        <div class="flex shrink-0 flex-col gap-2 md:sticky md:top-2 md:w-52 md:self-start">
          <button
            type="button"
            class="group relative aspect-2/3 w-full overflow-hidden rounded-2xl bg-muted shadow-(--lift) transition-transform duration-300 ease-out-expo hover:-translate-y-1"
            aria-label="Change image"
            @click="pickAvatar()"
          >
            <img v-if="avatar" :src="avatar" :alt="card.data.name" class="size-full object-cover" />
            <ImageIcon v-else class="absolute inset-0 m-auto size-8 text-muted-foreground" />
            <span
              class="absolute inset-x-0 bottom-0 bg-linear-to-t from-black/60 to-transparent px-3 pt-8 pb-3 text-left text-xs font-medium text-white opacity-0 transition-opacity group-hover:opacity-100"
              >Change image</span
            >
          </button>
          <Button v-if="avatar" size="sm" variant="ghost" @click="avatar = null"
            >Remove image</Button
          >
        </div>

        <Tabs default-value="main" class="min-w-0 flex-1 gap-6">
          <TabsList>
            <TabsTrigger value="main">Character</TabsTrigger>
            <TabsTrigger value="greetings">Greetings</TabsTrigger>
            <TabsTrigger value="prompts">Prompts</TabsTrigger>
            <TabsTrigger value="lorebook">Lorebook</TabsTrigger>
          </TabsList>

          <TabsContent value="main" class="flex flex-col gap-4">
            <div class="flex flex-col gap-2">
              <Label for="c-name">Name</Label>
              <Input id="c-name" v-model="card.data.name" />
            </div>
            <div v-for="f in MAIN_FIELDS" :key="f.key" class="flex flex-col gap-2">
              <Label :for="`c-${f.key}`">{{ f.label }}</Label>
              <Textarea :id="`c-${f.key}`" v-model="card.data[f.key]" :rows="f.rows" />
            </div>
            <div class="grid grid-cols-2 gap-4">
              <div class="flex flex-col gap-2">
                <Label for="c-creator">Creator</Label>
                <Input id="c-creator" v-model="card.data.creator" />
              </div>
              <div class="flex flex-col gap-2">
                <Label for="c-version">Version</Label>
                <Input id="c-version" v-model="card.data.character_version" />
              </div>
            </div>
            <div class="flex flex-col gap-2">
              <Label for="c-tags">Tags</Label>
              <Input
                id="c-tags"
                :model-value="card.data.tags.join(', ')"
                @change="card.data.tags = csv(($event.target as HTMLInputElement).value)"
              />
            </div>
          </TabsContent>

          <TabsContent value="greetings" class="flex flex-col gap-4">
            <div
              v-for="(_, i) in card.data.alternate_greetings"
              :key="i"
              class="flex flex-col gap-2"
            >
              <div class="flex items-center justify-between">
                <Label>Greeting {{ i + 2 }}</Label>
                <Button
                  size="icon-xs"
                  variant="ghost"
                  aria-label="Remove"
                  @click="card.data.alternate_greetings.splice(i, 1)"
                >
                  <XIcon />
                </Button>
              </div>
              <Textarea v-model="card.data.alternate_greetings[i]" :rows="5" />
            </div>
            <Button variant="outline" @click="card.data.alternate_greetings.push('')">
              <PlusIcon /> Add greeting
            </Button>
          </TabsContent>

          <TabsContent value="prompts" class="flex flex-col gap-4">
            <div v-for="f in PROMPT_FIELDS" :key="f.key" class="flex flex-col gap-2">
              <Label :for="`c-${f.key}`">{{ f.label }}</Label>
              <Textarea :id="`c-${f.key}`" v-model="card.data[f.key]" :rows="f.rows" />
            </div>
          </TabsContent>

          <TabsContent value="lorebook" class="flex flex-col gap-4">
            <div
              v-for="(entry, i) in card.data.character_book?.entries ?? []"
              :key="i"
              class="flex flex-col gap-3 rounded-2xl border bg-card p-4"
            >
              <div class="flex items-center gap-2">
                <Input
                  :model-value="entry.keys.join(', ')"
                  placeholder="Keywords, comma separated"
                  @change="entry.keys = csv(($event.target as HTMLInputElement).value)"
                />
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label="Remove"
                  @click="card.data.character_book?.entries.splice(i, 1)"
                >
                  <Trash2Icon />
                </Button>
              </div>
              <Textarea v-model="entry.content" :rows="3" placeholder="Content" />
              <div class="flex gap-6 text-sm">
                <Label class="flex items-center gap-2 font-normal">
                  <Switch v-model="entry.enabled" /> Enabled
                </Label>
                <Label class="flex items-center gap-2 font-normal">
                  <Switch
                    :model-value="entry.constant ?? false"
                    @update:model-value="entry.constant = $event"
                  />
                  Always on
                </Label>
              </div>
            </div>
            <Button variant="outline" @click="addEntry(card.data)"><PlusIcon /> Add entry</Button>
          </TabsContent>
        </Tabs>
      </div>
    </div>
  </div>
</template>
