<script setup lang="ts">
import {
  DramaIcon,
  FileUpIcon,
  GhostIcon,
  MessageSquareIcon,
  PinIcon,
  PuzzleIcon,
  SettingsIcon,
  SquarePenIcon,
  UsersIcon,
} from '@lucide/vue'
import { useEventListener } from '@vueuse/core'
import { computed, ref, type Component } from 'vue'
import { useRouter } from 'vue-router'
import { toast } from 'vue-sonner'

import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from '@/components/ui/command'
import { importChats } from '@/lib/exports'
import { reportError } from '@/lib/notify'
import type { ChatMode } from '@/lib/types'
import { useCharacters } from '@/stores/characters'
import { useChats } from '@/stores/chats'
import { usePlugins } from '@/stores/plugins'

const router = useRouter()
const chats = useChats()
const characters = useCharacters()
const plugins = usePlugins()
const open = ref(false)

useEventListener('keydown', (event: KeyboardEvent) => {
  if (event.key.toLowerCase() !== 'k' || !(event.ctrlKey || event.metaKey)) return
  event.preventDefault()
  open.value = !open.value
})

interface Command {
  id: string
  label: string
  icon: Component
  run: () => unknown
}

const go = (path: string) => router.push(path)

const actions: Command[] = [
  { id: 'new', label: 'New chat', icon: SquarePenIcon, run: () => go('/') },
  {
    id: 'private',
    label: 'Private chat',
    icon: GhostIcon,
    run: () => go(`/c/${chats.create({ private: true }).id}`),
  },
  {
    id: 'import',
    label: 'Import chat',
    icon: FileUpIcon,
    run: async () => {
      const c = await importChats()
      if (c) await go(`/c/${c.id}`)
    },
  },
  { id: 'characters', label: 'Characters', icon: UsersIcon, run: () => go('/characters') },
  { id: 'settings', label: 'Settings', icon: SettingsIcon, run: () => go('/settings') },
]

const pluginCommands = computed(() =>
  Object.entries(plugins.commands).map(([id, { spec }]) => ({
    id,
    label: spec.label,
    icon: PuzzleIcon,
    run: () =>
      spec.run({
        notify: (message) => void toast(message),
        newChat: async (mode) => {
          if (mode !== 'chat' && !(mode in plugins.modes)) throw new Error(`Unknown mode: ${mode}`)
          await go(`/c/${chats.create({ mode: mode as ChatMode }).id}`)
        },
      }),
  })),
)

const savedChats = computed(() =>
  chats.sorted.filter((c) => !c.private).toSorted((a, b) => Number(b.pinned) - Number(a.pinned)),
)

function run(command: () => unknown) {
  open.value = false
  Promise.resolve().then(command).catch(reportError)
}

function startRoleplay(characterId: string) {
  run(() => go(`/c/${chats.create({ characterId }).id}`))
}
</script>

<template>
  <CommandDialog
    v-model:open="open"
    title="Command palette"
    description="Search commands and chats"
  >
    <CommandInput placeholder="Search" />
    <CommandList>
      <CommandEmpty>No results</CommandEmpty>
      <CommandGroup heading="Actions">
        <CommandItem
          v-for="a in [...actions, ...pluginCommands]"
          :key="a.id"
          :value="`action:${a.id}`"
          @select="run(a.run)"
        >
          <component :is="a.icon" />
          {{ a.label }}
        </CommandItem>
      </CommandGroup>
      <template v-if="savedChats.length">
        <CommandSeparator />
        <CommandGroup heading="Chats">
          <CommandItem
            v-for="c in savedChats"
            :key="c.id"
            :value="`chat:${c.id}`"
            @select="run(() => go(`/c/${c.id}`))"
          >
            <DramaIcon v-if="c.mode === 'roleplay'" />
            <MessageSquareIcon v-else />
            <span class="truncate">{{ c.title }}</span>
            <CommandShortcut v-if="c.pinned"><PinIcon class="size-3.5" /></CommandShortcut>
          </CommandItem>
        </CommandGroup>
      </template>
      <template v-if="characters.characters.length">
        <CommandSeparator />
        <CommandGroup heading="Characters">
          <CommandItem
            v-for="ch in characters.characters"
            :key="ch.id"
            :value="`character:${ch.id}`"
            @select="startRoleplay(ch.id)"
          >
            <UsersIcon />
            <span class="truncate">{{ ch.card.data.name }}</span>
          </CommandItem>
        </CommandGroup>
      </template>
    </CommandList>
  </CommandDialog>
</template>
