<script setup lang="ts">
import {
  ExternalLinkIcon,
  FolderClockIcon,
  FolderIcon,
  FolderOpenIcon,
  FolderPlusIcon,
  LayersIcon,
} from '@lucide/vue'
import { revealItemInDir } from '@tauri-apps/plugin-opener'
import { computed } from 'vue'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { reportError } from '@/lib/notify'
import type { Conversation } from '@/lib/types'
import { folderName } from '@/plugins/host/folders'
import { openTemp } from '@/plugins/host/temp'
import { useChats } from '@/stores/chats'
import { useProjects } from '@/stores/projects'

const props = defineProps<{ conversation: Conversation; disabled: boolean }>()
const emit = defineEmits<{ addFolder: [] }>()

const NO_PROJECT = 'none'

const chats = useChats()
const projects = useProjects()

const project = computed(() => projects.byId(props.conversation.projectId))
const folders = computed(() => projects.foldersOf(props.conversation))
const label = computed(() => {
  const [primary, ...others] = folders.value
  if (!primary) return 'Temporary folder'
  return folderName(primary) + (others.length ? ` +${others.length}` : '')
})

const showFolder = async () =>
  revealItemInDir(folders.value[0] ?? (await openTemp(props.conversation)).folder)

const setProject = (id: string) =>
  chats.setFlags(props.conversation, { projectId: id === NO_PROJECT ? null : id })
</script>

<template>
  <DropdownMenu>
    <DropdownMenuTrigger as-child>
      <Button
        size="sm"
        variant="ghost"
        class="max-w-44 rounded-full text-muted-foreground"
        aria-label="Environment"
        :disabled="disabled"
      >
        <LayersIcon v-if="folders.length > 1" />
        <FolderOpenIcon v-else-if="folders.length" />
        <FolderClockIcon v-else />
        <span class="truncate">{{ label }}</span>
      </Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" class="w-72">
      <template v-if="folders.length">
        <DropdownMenuLabel>Folders</DropdownMenuLabel>
        <div
          v-for="(path, i) in folders"
          :key="path"
          :title="path"
          class="flex min-w-0 items-center gap-2 px-2 py-1 text-sm"
        >
          <FolderIcon class="size-4 shrink-0 text-muted-foreground" />
          <span class="shrink-0">{{ folderName(path) }}</span>
          <span class="truncate text-xs text-muted-foreground">{{ path }}</span>
          <Badge v-if="i === 0 && folders.length > 1" variant="secondary" class="ml-auto">
            Primary
          </Badge>
        </div>
      </template>
      <DropdownMenuItem @select="emit('addFolder')">
        <FolderPlusIcon /> {{ project ? 'Add folder' : 'Choose folder' }}
      </DropdownMenuItem>
      <DropdownMenuItem @select="showFolder().catch(reportError)">
        <ExternalLinkIcon /> Show in file manager
      </DropdownMenuItem>
      <template v-if="!conversation.private">
        <DropdownMenuItem
          v-if="!project && folders.length"
          @select="chats.makeProject(conversation).catch(reportError)"
        >
          <LayersIcon /> Turn into project
        </DropdownMenuItem>
        <template v-if="projects.projects.length">
          <DropdownMenuSeparator />
          <DropdownMenuLabel>Project</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            :model-value="conversation.projectId ?? NO_PROJECT"
            class="max-h-56 overflow-y-auto"
            @update:model-value="setProject(String($event)).catch(reportError)"
          >
            <DropdownMenuRadioItem :value="NO_PROJECT">None</DropdownMenuRadioItem>
            <DropdownMenuRadioItem v-for="p in projects.projects" :key="p.id" :value="p.id">
              <span class="truncate">{{ p.name }}</span>
            </DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </template>
      </template>
    </DropdownMenuContent>
  </DropdownMenu>
</template>
