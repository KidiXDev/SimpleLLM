<script setup lang="ts">
import { MessageSquarePlusIcon, PlusIcon, UploadIcon, UsersIcon } from '@lucide/vue'
import { useFileDialog } from '@vueuse/core'
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { toast } from 'vue-sonner'

import { Button } from '@/components/ui/button'
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { Input } from '@/components/ui/input'
import { SidebarTrigger } from '@/components/ui/sidebar'
import { emptyCard } from '@/lib/cards/card'
import { reportError } from '@/lib/notify'
import { newId } from '@/lib/types'
import { useCharacters } from '@/stores/characters'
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

async function create() {
  const c = await characters.save({ id: newId(), card: emptyCard(), avatar: null })
  await router.push(`/characters/${c.id}`)
}

async function startChat(characterId: string) {
  const c = chats.create({ characterId })
  await router.push(`/c/${c.id}`)
}
</script>

<template>
  <div class="flex h-svh min-w-0 flex-col">
    <header class="flex h-12 shrink-0 items-center gap-2 border-b px-2">
      <SidebarTrigger />
      <h1 class="font-medium">Characters</h1>
      <Input v-model="query" class="ml-auto h-8 w-56" placeholder="Search" />
      <Button size="sm" variant="outline" @click="pickFiles()"><UploadIcon /> Import</Button>
      <Button size="sm" @click="create().catch(reportError)"><PlusIcon /> New</Button>
    </header>

    <Empty v-if="!characters.characters.length" class="flex-1">
      <EmptyHeader>
        <EmptyMedia variant="icon"><UsersIcon /></EmptyMedia>
        <EmptyTitle>No characters</EmptyTitle>
        <EmptyDescription>Import PNG, JSON or CHARX cards (V1, V2, V3).</EmptyDescription>
      </EmptyHeader>
    </Empty>

    <div
      v-else
      class="grid flex-1 auto-rows-min grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-4 overflow-y-auto p-6"
    >
      <div
        v-for="c in visible"
        :key="c.id"
        class="group relative flex flex-col overflow-hidden rounded-xl border bg-card transition-shadow hover:shadow-md"
      >
        <RouterLink :to="`/characters/${c.id}`" class="flex flex-col">
          <div class="aspect-2/3 bg-muted">
            <img
              v-if="c.avatar"
              :src="c.avatar"
              :alt="c.card.data.name"
              class="size-full object-cover"
              loading="lazy"
            />
            <div
              v-else
              class="flex size-full items-center justify-center text-4xl text-muted-foreground"
            >
              {{ c.card.data.name.slice(0, 1) }}
            </div>
          </div>
          <div class="flex flex-col gap-0.5 p-3">
            <span class="truncate text-sm font-medium">{{ c.card.data.name }}</span>
            <span class="truncate text-xs text-muted-foreground">
              {{ c.card.data.creator || c.card.data.tags.slice(0, 3).join(', ') || ' ' }}
            </span>
          </div>
        </RouterLink>
        <Button
          size="icon-sm"
          variant="secondary"
          class="absolute top-2 right-2 opacity-0 shadow transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
          aria-label="Start chat"
          @click="startChat(c.id).catch(reportError)"
        >
          <MessageSquarePlusIcon />
        </Button>
      </div>
    </div>
  </div>
</template>
