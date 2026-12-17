<script setup lang="ts">
import {
  DramaIcon,
  EllipsisIcon,
  GhostIcon,
  MessageSquareIcon,
  MonitorIcon,
  MoonIcon,
  PencilIcon,
  SettingsIcon,
  SquarePenIcon,
  SunIcon,
  Trash2Icon,
  UsersIcon,
} from '@lucide/vue'
import { useColorMode } from '@vueuse/core'
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'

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
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInput,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
} from '@/components/ui/sidebar'
import { reportError } from '@/lib/notify'
import type { Conversation } from '@/lib/types'
import { useChats } from '@/stores/chats'

const chats = useChats()
const route = useRoute()
const router = useRouter()
const { store: theme } = useColorMode()

const query = ref('')
const renaming = ref<Conversation>()
const renameTo = ref('')
const deleting = ref<Conversation>()

const visible = computed(() => {
  const q = query.value.trim().toLowerCase()
  if (!q) return chats.sorted
  return chats.sorted.filter((c) => !c.private && c.title.toLowerCase().includes(q))
})

function startPrivate() {
  const c = chats.create({ private: true })
  router.push(`/c/${c.id}`).catch(reportError)
}

function startRename(c: Conversation) {
  renaming.value = c
  renameTo.value = c.title
}

async function rename() {
  const c = renaming.value
  const title = renameTo.value.trim()
  if (c && title) await chats.update(c, { title })
  renaming.value = undefined
}

async function confirmDelete() {
  const c = deleting.value
  deleting.value = undefined
  if (!c) return
  await chats.remove(c.id)
  if (route.params['id'] === c.id) await router.replace('/')
}

const THEMES = [
  { value: 'light', icon: SunIcon, label: 'Light' },
  { value: 'dark', icon: MoonIcon, label: 'Dark' },
  { value: 'auto', icon: MonitorIcon, label: 'System' },
] as const
</script>

<template>
  <Sidebar>
    <SidebarHeader>
      <div class="flex items-center justify-between px-2 pt-1">
        <span class="font-semibold tracking-tight">SimpleLLM</span>
        <Button size="icon-sm" variant="ghost" aria-label="Private chat" @click="startPrivate">
          <GhostIcon />
        </Button>
      </div>
      <SidebarMenu>
        <SidebarMenuItem>
          <SidebarMenuButton as-child :is-active="route.path === '/'">
            <RouterLink to="/"><SquarePenIcon /> New chat</RouterLink>
          </SidebarMenuButton>
        </SidebarMenuItem>
        <SidebarMenuItem>
          <SidebarMenuButton as-child :is-active="route.path.startsWith('/characters')">
            <RouterLink to="/characters"><UsersIcon /> Characters</RouterLink>
          </SidebarMenuButton>
        </SidebarMenuItem>
      </SidebarMenu>
      <SidebarInput v-model="query" placeholder="Search chats" />
    </SidebarHeader>

    <SidebarContent>
      <SidebarGroup>
        <SidebarGroupLabel>Chats</SidebarGroupLabel>
        <SidebarGroupContent>
          <SidebarMenu>
            <SidebarMenuItem v-for="c in visible" :key="c.id">
              <SidebarMenuButton as-child :is-active="route.params['id'] === c.id">
                <RouterLink :to="`/c/${c.id}`">
                  <GhostIcon v-if="c.private" />
                  <DramaIcon v-else-if="c.mode === 'roleplay'" />
                  <MessageSquareIcon v-else />
                  <span class="truncate">{{ c.title }}</span>
                </RouterLink>
              </SidebarMenuButton>
              <DropdownMenu>
                <DropdownMenuTrigger as-child>
                  <SidebarMenuAction show-on-hover aria-label="Chat actions">
                    <EllipsisIcon />
                  </SidebarMenuAction>
                </DropdownMenuTrigger>
                <DropdownMenuContent side="right" align="start">
                  <DropdownMenuItem @select="startRename(c)"
                    ><PencilIcon /> Rename</DropdownMenuItem
                  >
                  <DropdownMenuItem variant="destructive" @select="deleting = c">
                    <Trash2Icon /> Delete
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarGroupContent>
      </SidebarGroup>
    </SidebarContent>

    <SidebarFooter>
      <SidebarMenu>
        <SidebarMenuItem>
          <SidebarMenuButton as-child :is-active="route.path === '/settings'">
            <RouterLink to="/settings"><SettingsIcon /> Settings</RouterLink>
          </SidebarMenuButton>
        </SidebarMenuItem>
      </SidebarMenu>
      <div class="flex gap-1 px-2">
        <Button
          v-for="t in THEMES"
          :key="t.value"
          size="icon-sm"
          :variant="theme === t.value ? 'secondary' : 'ghost'"
          :aria-label="t.label"
          @click="theme = t.value"
        >
          <component :is="t.icon" />
        </Button>
      </div>
    </SidebarFooter>
  </Sidebar>

  <Dialog :open="!!renaming" @update:open="!$event && (renaming = undefined)">
    <DialogContent>
      <DialogHeader><DialogTitle>Rename chat</DialogTitle></DialogHeader>
      <form class="flex flex-col gap-4" @submit.prevent="rename().catch(reportError)">
        <Input v-model="renameTo" aria-label="Title" />
        <DialogFooter
          ><Button type="submit" :disabled="!renameTo.trim()">Save</Button></DialogFooter
        >
      </form>
    </DialogContent>
  </Dialog>

  <AlertDialog :open="!!deleting" @update:open="!$event && (deleting = undefined)">
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>Delete “{{ deleting?.title }}”?</AlertDialogTitle>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel>Cancel</AlertDialogCancel>
        <AlertDialogAction variant="destructive" @click="confirmDelete().catch(reportError)">
          Delete
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
</template>
