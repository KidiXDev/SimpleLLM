<script setup lang="ts">
import {
  ArchiveIcon,
  DownloadIcon,
  EllipsisIcon,
  FolderIcon,
  FolderInputIcon,
  GhostIcon,
  MonitorIcon,
  MoonIcon,
  PencilIcon,
  PinIcon,
  PinOffIcon,
  PlusIcon,
  PuzzleIcon,
  SearchIcon,
  SettingsIcon,
  SquarePenIcon,
  SunIcon,
  UsersIcon,
} from '@lucide/vue'
import { useColorMode, watchDebounced } from '@vueuse/core'
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import ChatIcon from '@/components/ChatIcon.vue'
import ContextActions from '@/components/ContextActions.vue'
import DeleteConfirmDialog from '@/components/DeleteConfirmDialog.vue'
import DropdownActions from '@/components/DropdownActions.vue'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInput,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
} from '@/components/ui/sidebar'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useDeleteConfirm } from '@/composables/useDeleteConfirm'
import { usePluginActions } from '@/composables/usePluginActions'
import type { Action } from '@/lib/actions'
import { exportConversation } from '@/lib/exports'
import { reportError } from '@/lib/notify'
import { newId, type Conversation } from '@/lib/types'
import { useChats } from '@/stores/chats'
import { usePlugins } from '@/stores/plugins'
import { useProjects } from '@/stores/projects'

const chats = useChats()
const projects = useProjects()
const plugins = usePlugins()
const route = useRoute()
const router = useRouter()
const pluginActions = usePluginActions()
const { store: theme } = useColorMode()

const query = ref('')
const renaming = ref<Conversation>()
const renameTo = ref('')
const moving = ref<Conversation>()
const projectOpen = ref(false)
const projectName = ref('')
const deletion = useDeleteConfirm(async (c: Conversation) => {
  await chats.remove(c.id)
  if (route.params['id'] === c.id) await router.replace('/')
})
const { target: deleting, open: deleteOpen } = deletion

const DAY = 86_400_000

const messageMatches = ref(new Set<string>())
watchDebounced(
  query,
  async (value) => {
    const q = value.trim()
    const matches = q
      ? await chats.searchMessages(q).catch(() => new Set<string>())
      : new Set<string>()
    if (value === query.value) messageMatches.value = matches
  },
  { debounce: 200 },
)

const groups = computed(() => {
  const q = query.value.trim().toLowerCase()
  const list = q
    ? chats.sorted.filter(
        (c) => !c.private && (c.title.toLowerCase().includes(q) || messageMatches.value.has(c.id)),
      )
    : chats.sorted.filter((c) => !c.archived && !c.projectId)
  const today = new Date().setHours(0, 0, 0, 0)
  const buckets = [
    { label: 'Pinned', items: [] as Conversation[] },
    { label: 'Today', items: [] as Conversation[] },
    { label: 'Yesterday', items: [] as Conversation[] },
    { label: 'Earlier', items: [] as Conversation[] },
  ]
  for (const c of list) {
    const bucket = c.pinned ? 0 : c.updatedAt >= today ? 1 : c.updatedAt >= today - DAY ? 2 : 3
    buckets[bucket]?.items.push(c)
  }
  return buckets.filter((b) => b.items.length)
})

const MAX_PROJECT_CHATS = 8
const openProject = computed(() => {
  const id = String(route.params['id'] ?? '')
  return route.path.startsWith('/projects/') ? id : (chats.byId(id)?.projectId ?? null)
})
const projectChats = computed(() =>
  chats.sorted
    .filter((c) => c.projectId && c.projectId === openProject.value && !c.archived)
    .slice(0, MAX_PROJECT_CHATS),
)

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

async function createProject() {
  const project = {
    id: newId(),
    name: projectName.value.trim(),
    instructions: '',
    workspaceId: null,
    folders: [],
  }
  await projects.save(project)
  projectOpen.value = false
  projectName.value = ''
  await router.push(`/projects/${project.id}`)
}

async function moveTo(projectId: unknown) {
  const c = moving.value
  moving.value = undefined
  if (c) await chats.setFlags(c, { projectId: projectId === 'none' ? null : String(projectId) })
}

function chatActions(c: Conversation): Action[] {
  return [
    c.pinned
      ? { label: 'Unpin', icon: PinOffIcon, run: () => chats.setFlags(c, { pinned: false }) }
      : { label: 'Pin', icon: PinIcon, run: () => chats.setFlags(c, { pinned: true }) },
    { label: 'Rename', icon: PencilIcon, run: () => startRename(c) },
    ...(c.private
      ? []
      : [
          { label: 'Move to project', icon: FolderInputIcon, run: () => (moving.value = c) },
          {
            label: c.archived ? 'Unarchive' : 'Archive',
            icon: ArchiveIcon,
            run: () => chats.setFlags(c, { archived: !c.archived }),
          },
          { label: 'Export', icon: DownloadIcon, run: () => exportConversation(c) },
        ]),
    ...pluginActions('chat', c),
    deletion.action(c),
  ]
}

const THEMES = [
  { value: 'light', icon: SunIcon, label: 'Light' },
  { value: 'dark', icon: MoonIcon, label: 'Dark' },
  { value: 'auto', icon: MonitorIcon, label: 'System' },
] as const
</script>

<template>
  <Sidebar variant="inset" class="top-(--titlebar-height) h-[calc(100svh-var(--titlebar-height))]">
    <SidebarHeader class="gap-3 px-3 pt-3">
      <div class="flex h-8 items-center justify-between pl-1">
        <span class="text-[0.9375rem] font-bold tracking-tight">SimpleLLM</span>
        <Tooltip>
          <TooltipTrigger as-child>
            <Button size="icon-sm" variant="ghost" aria-label="Private chat" @click="startPrivate">
              <GhostIcon />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="right">Private chat</TooltipContent>
        </Tooltip>
      </div>
      <Button as-child class="press h-10 w-full justify-start gap-2 rounded-xl px-3">
        <RouterLink to="/"><SquarePenIcon /> New chat</RouterLink>
      </Button>
      <SidebarMenu>
        <SidebarMenuItem>
          <SidebarMenuButton as-child :is-active="route.path.startsWith('/characters')">
            <RouterLink to="/characters"><UsersIcon /> Characters</RouterLink>
          </SidebarMenuButton>
        </SidebarMenuItem>
        <SidebarMenuItem v-for="v in plugins.viewPages" :key="v.path">
          <SidebarMenuButton as-child :is-active="route.path === v.path">
            <RouterLink :to="v.path"><PuzzleIcon /> {{ v.title }}</RouterLink>
          </SidebarMenuButton>
        </SidebarMenuItem>
      </SidebarMenu>
      <div class="relative">
        <SearchIcon
          class="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 opacity-50"
        />
        <SidebarInput v-model="query" class="h-9 rounded-lg pl-8" placeholder="Search chats" />
      </div>
    </SidebarHeader>

    <SidebarContent class="px-1">
      <SidebarGroup>
        <SidebarGroupLabel>Projects</SidebarGroupLabel>
        <SidebarGroupAction aria-label="New project" @click="projectOpen = true">
          <PlusIcon />
        </SidebarGroupAction>
        <SidebarGroupContent>
          <SidebarMenu>
            <SidebarMenuItem v-for="p in projects.projects" :key="p.id">
              <SidebarMenuButton as-child :is-active="route.path === `/projects/${p.id}`">
                <RouterLink :to="`/projects/${p.id}`">
                  <FolderIcon />
                  <span class="truncate">{{ p.name }}</span>
                </RouterLink>
              </SidebarMenuButton>
              <SidebarMenuSub v-if="p.id === openProject && projectChats.length">
                <SidebarMenuSubItem v-for="c in projectChats" :key="c.id">
                  <ContextActions :actions="chatActions(c)">
                    <SidebarMenuSubButton as-child :is-active="route.params['id'] === c.id">
                      <RouterLink :to="`/c/${c.id}`">
                        <ChatIcon :conversation="c" />
                        <span class="truncate">{{ c.title }}</span>
                      </RouterLink>
                    </SidebarMenuSubButton>
                  </ContextActions>
                </SidebarMenuSubItem>
              </SidebarMenuSub>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarGroupContent>
      </SidebarGroup>
      <SidebarGroup v-for="group in groups" :key="group.label">
        <SidebarGroupLabel>{{ group.label }}</SidebarGroupLabel>
        <SidebarGroupContent>
          <TransitionGroup
            tag="ul"
            name="list"
            class="relative flex w-full min-w-0 flex-col gap-0.5"
          >
            <SidebarMenuItem v-for="c in group.items" :key="c.id">
              <ContextActions :actions="chatActions(c)">
                <SidebarMenuButton as-child :is-active="route.params['id'] === c.id">
                  <RouterLink :to="`/c/${c.id}`">
                    <ChatIcon :conversation="c" />
                    <span class="truncate">{{ c.title }}</span>
                  </RouterLink>
                </SidebarMenuButton>
              </ContextActions>
              <DropdownActions :actions="chatActions(c)" side="right">
                <SidebarMenuAction show-on-hover aria-label="Chat actions">
                  <EllipsisIcon />
                </SidebarMenuAction>
              </DropdownActions>
            </SidebarMenuItem>
          </TransitionGroup>
        </SidebarGroupContent>
      </SidebarGroup>
    </SidebarContent>

    <SidebarFooter class="flex-row items-center gap-2 px-3 pb-3">
      <SidebarMenu class="flex-1">
        <SidebarMenuItem>
          <SidebarMenuButton as-child :is-active="route.path === '/settings'">
            <RouterLink to="/settings"><SettingsIcon /> Settings</RouterLink>
          </SidebarMenuButton>
        </SidebarMenuItem>
      </SidebarMenu>
      <div
        class="flex gap-0.5 rounded-lg bg-sidebar-accent p-0.5"
        role="radiogroup"
        aria-label="Theme"
      >
        <button
          v-for="t in THEMES"
          :key="t.value"
          type="button"
          role="radio"
          :aria-checked="theme === t.value"
          :aria-label="t.label"
          class="grid size-7 place-items-center rounded-md text-sidebar-foreground/60 transition-colors hover:text-sidebar-foreground aria-checked:bg-sidebar aria-checked:text-sidebar-foreground aria-checked:shadow-sm [&_svg]:size-3.5"
          @click="theme = t.value"
        >
          <component :is="t.icon" />
        </button>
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

  <Dialog v-model:open="projectOpen">
    <DialogContent>
      <DialogHeader><DialogTitle>New project</DialogTitle></DialogHeader>
      <form class="flex flex-col gap-4" @submit.prevent="createProject().catch(reportError)">
        <Input v-model="projectName" aria-label="Name" />
        <DialogFooter>
          <Button type="submit" :disabled="!projectName.trim()">Create</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>

  <Dialog :open="!!moving" @update:open="!$event && (moving = undefined)">
    <DialogContent>
      <DialogHeader><DialogTitle>Move to project</DialogTitle></DialogHeader>
      <Select
        :model-value="moving?.projectId ?? 'none'"
        @update:model-value="moveTo($event).catch(reportError)"
      >
        <SelectTrigger class="w-full" aria-label="Project"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="none">No project</SelectItem>
          <SelectItem v-for="p in projects.projects" :key="p.id" :value="p.id">
            {{ p.name }}
          </SelectItem>
        </SelectContent>
      </Select>
    </DialogContent>
  </Dialog>

  <DeleteConfirmDialog
    v-model:open="deleteOpen"
    :name="deleting?.title"
    @confirm="deletion.confirm().catch(reportError)"
  />
</template>
