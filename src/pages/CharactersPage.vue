<script setup lang="ts">
import {
  FileDownIcon,
  ImageDownIcon,
  MessageSquarePlusIcon,
  PencilIcon,
  PlusIcon,
  SearchIcon,
  UploadIcon,
} from '@lucide/vue'
import { useFileDialog } from '@vueuse/core'
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { toast } from 'vue-sonner'

import ContextActions from '@/components/ContextActions.vue'
import PageHeader from '@/components/PageHeader.vue'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useDeleteConfirm } from '@/composables/useDeleteConfirm'
import type { Action } from '@/lib/actions'
import { emptyCard } from '@/lib/cards/card'
import { exportCard } from '@/lib/exports'
import { reportError } from '@/lib/notify'
import { newId } from '@/lib/types'
import { useCharacters, type Character } from '@/stores/characters'
import { useChats } from '@/stores/chats'

const router = useRouter()
const characters = useCharacters()
const chats = useChats()
const query = ref('')

const visible = computed(() => {
  const q = query.value.trim().toLowerCase()
  return characters.characters.filter(
    (c) =>
      !q ||
      c.card.data.name.toLowerCase().includes(q) ||
      c.card.data.tags.some((t) => t.toLowerCase().includes(q)),
  )
})

const { open: pickFiles, onChange } = useFileDialog({
  accept: '.png,.json,.charx,image/png,application/json',
  multiple: true,
})
onChange(async (files) => {
  if (!files?.length) return
  const errors = await characters.importFiles([...files])
  const imported = files.length - errors.length
  if (imported) toast.success(`Imported ${imported}`)
  for (const error of errors) toast.error(error)
})

const rosterNo = (id: string) =>
  String(characters.characters.findIndex((c) => c.id === id) + 1).padStart(3, '0')

async function create() {
  const c = await characters.save({ id: newId(), card: emptyCard(), avatar: null })
  await router.push(`/characters/${c.id}`)
}

const deletion = useDeleteConfirm((c: Character) => characters.remove(c.id))
const { target: deleting, open: deleteOpen } = deletion

function cardActions(c: Character): Action[] {
  return [
    { label: 'Chat', icon: MessageSquarePlusIcon, run: () => startChat(c.id) },
    { label: 'Edit', icon: PencilIcon, run: () => router.push(`/characters/${c.id}`) },
    {
      label: 'Export PNG',
      icon: ImageDownIcon,
      separated: true,
      run: () => exportCard(c.card, c.avatar, 'png'),
    },
    { label: 'Export JSON', icon: FileDownIcon, run: () => exportCard(c.card, c.avatar, 'json') },
    deletion.action(c),
  ]
}

async function startChat(characterId: string) {
  const c = chats.create({ characterId })
  await router.push(`/c/${c.id}`)
}
</script>

<template>
  <div class="flex h-full min-w-0 flex-col">
    <PageHeader>
      <h1 class="font-semibold">Characters</h1>
      <span v-if="characters.characters.length" class="text-sm text-muted-foreground tabular-nums">
        {{ characters.characters.length }}
      </span>
      <div class="relative ml-auto">
        <SearchIcon
          class="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
        />
        <Input v-model="query" class="h-8 w-56 rounded-lg pl-8" placeholder="Search" />
      </div>
      <Button size="sm" variant="outline" class="rounded-lg" @click="pickFiles()">
        <UploadIcon /> Import
      </Button>
      <Button size="sm" class="press rounded-lg" @click="create().catch(reportError)">
        <PlusIcon /> New
      </Button>
    </PageHeader>

    <div
      v-if="!characters.characters.length"
      class="flex flex-1 flex-col items-center justify-center gap-6 px-6 pb-14 text-center"
    >
      <div
        class="lcd-dots grid aspect-2/3 w-32 animate-pop place-items-center rounded-2xl font-pixel text-[48px] leading-none text-lcd-ink shadow-(--lift)"
        aria-hidden="true"
      >
        ?
      </div>
      <div class="flex animate-rise flex-col items-center gap-2 [animation-delay:80ms]">
        <h2 class="text-xl font-semibold tracking-tight">No characters yet</h2>
        <p class="text-sm text-muted-foreground">PNG, JSON or CHARX cards, V1 to V3.</p>
        <Button class="press mt-2 h-10 rounded-xl px-5" @click="pickFiles()">
          <UploadIcon /> Import cards
        </Button>
      </div>
    </div>

    <div
      v-else
      class="grid flex-1 auto-rows-min grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-x-5 gap-y-7 overflow-y-auto px-6 pt-2 pb-8"
    >
      <ContextActions v-for="(c, i) in visible" :key="c.id" :actions="cardActions(c)">
        <article
          class="group relative flex animate-rise flex-col gap-3"
          :style="{ animationDelay: `${Math.min(i, 12) * 30}ms` }"
        >
          <RouterLink
            :to="`/characters/${c.id}`"
            class="relative block aspect-2/3 overflow-hidden rounded-2xl bg-muted shadow-(--lift) transition-transform duration-300 ease-out-expo group-hover:-translate-y-1"
          >
            <img
              v-if="c.avatar"
              :src="c.avatar"
              :alt="c.card.data.name"
              class="size-full object-cover transition-transform duration-500 ease-out-expo group-hover:scale-[1.03]"
              loading="lazy"
            />
            <span
              v-else
              class="lcd-dots grid size-full place-items-center font-pixel text-[48px] leading-none text-lcd-ink"
            >
              {{ c.card.data.name.slice(0, 1) }}
            </span>
            <span
              class="pixel-text absolute top-2 left-2 rounded-md bg-lcd-ink px-1.5 py-1 text-lcd shadow-sm"
            >
              No.{{ rosterNo(c.id) }}
            </span>
          </RouterLink>
          <div class="flex items-start justify-between gap-2 px-0.5">
            <RouterLink :to="`/characters/${c.id}`" class="flex min-w-0 flex-col gap-0.5">
              <span class="truncate text-sm font-semibold">{{ c.card.data.name }}</span>
              <span class="truncate text-xs text-muted-foreground">
                {{ c.card.data.creator || c.card.data.tags.slice(0, 3).join(', ') || 'No tags' }}
              </span>
            </RouterLink>
            <Button
              size="icon-sm"
              class="press shrink-0 rounded-full opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
              aria-label="Start chat"
              @click="startChat(c.id).catch(reportError)"
            >
              <MessageSquarePlusIcon />
            </Button>
          </div>
        </article>
      </ContextActions>
    </div>

    <AlertDialog v-model:open="deleteOpen">
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {{ deleting?.card.data.name }}?</AlertDialogTitle>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" @click="deletion.confirm().catch(reportError)">
            Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
</template>
