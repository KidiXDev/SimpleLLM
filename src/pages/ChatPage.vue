<script setup lang="ts">
import {
  BotIcon,
  DownloadIcon,
  EllipsisIcon,
  FolderIcon,
  GhostIcon,
  MessageSquareIcon,
} from '@lucide/vue'
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { toast } from 'vue-sonner'

import EnvironmentPicker from '@/components/agent/EnvironmentPicker.vue'
import ChatMessage from '@/components/chat/ChatMessage.vue'
import ChatSettings from '@/components/chat/ChatSettings.vue'
import Composer, { type MentionSource, type SlashCommand } from '@/components/chat/Composer.vue'
import ModelPicker from '@/components/chat/ModelPicker.vue'
import PageHeader from '@/components/PageHeader.vue'
import Mascot from '@/components/pet/Mascot.vue'
import Segmented from '@/components/Segmented.vue'
import PluginAccessDialog from '@/components/settings/PluginAccessDialog.vue'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from '@/components/ui/message-scroller'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useCharacterAvatar } from '@/composables/useCharacterAvatar'
import { useSkills } from '@/composables/useSkills'
import { exportConversation } from '@/lib/exports'
import { pickFolder } from '@/lib/files'
import { reportError } from '@/lib/notify'
import type { Attachment, Conversation, Message, Permission } from '@/lib/types'
import { createWorkspace } from '@/plugins/host/folders'
import { findPaths, readImage } from '@/plugins/host/tools'
import { useCharacters } from '@/stores/characters'
import { useChats } from '@/stores/chats'
import { usePlugins } from '@/stores/plugins'
import { useProjects } from '@/stores/projects'
import { CHAT_WIDTHS, useSettings } from '@/stores/settings'

const props = defineProps<{ id?: string }>()

const PERMISSIONS = [
  { value: 'auto', label: 'Auto' },
  { value: 'manual', label: 'Manual' },
  { value: 'plan', label: 'Plan' },
] as const satisfies readonly { value: Permission; label: string }[]

const router = useRouter()
const chats = useChats()
const settings = useSettings()
const chatWidth = computed(
  () => CHAT_WIDTHS.find((w) => w.value === settings.prefs.chatWidth)?.className ?? 'max-w-3xl',
)
const characters = useCharacters()
const projects = useProjects()
const plugins = usePlugins()

const conversation = computed(() => (props.id ? chats.byId(props.id) : undefined))
const messages = computed<Message[]>(() => (props.id ? chats.messages[props.id] : undefined) ?? [])
const draftWebSearch = ref(false)

watch(
  () => props.id,
  async (id) => {
    if (!id) return
    if (!chats.byId(id)) return void router.replace('/')
    await chats.loadMessages(id)
  },
  { immediate: true },
)

const project = computed(() => projects.byId(conversation.value?.projectId ?? null))
const canAttachImages = computed(
  () => settings.workspaceById(conversation.value?.workspaceId ?? null)?.vision ?? true,
)

async function setWorkspace(id: unknown) {
  if (typeof id !== 'string') return
  if (conversation.value) return chats.applyWorkspace(conversation.value, id)
  await router.push(`/c/${chats.create({ workspaceId: id }).id}`)
}

const character = computed(() => characters.byId(conversation.value?.characterId ?? null))
const avatar = useCharacterAvatar(() => character.value?.id)
const running = computed(() => (props.id ? chats.isRunning(props.id) : false))
const noProvider = computed(() => settings.providers.length === 0)
const greeting = computed(() => {
  if (noProvider.value) return ''
  if (conversation.value?.private) return 'Private chat'
  if (mode.value?.folder) return 'What should we work on?'
  if (character.value) return `Chat with ${character.value.card.data.name}`
  return 'What can I help with?'
})

const isAgent = computed(() => conversation.value?.mode === 'agent')
const modeId = computed(() => conversation.value?.agent?.mode ?? 'chat')
const mode = computed(() => plugins.modeInfo(modeId.value))
const modeLocked = computed(() => isAgent.value && !(modeId.value in plugins.modes))
const modePlugin = computed(() => plugins.modePlugin(modeId.value)?.manifest)
const modeOptions = computed(() => [
  { value: 'chat', label: 'Chat', icon: MessageSquareIcon },
  ...plugins.activeModes.map((m) => ({ value: m.id, label: m.label, icon: BotIcon })),
])

const approving = ref<string | null>(null)

async function enableMode() {
  const id = modePlugin.value?.id
  if (!id) return
  if (plugins.missing(id).length) approving.value = id
  else await plugins.setEnabled(id, true)
}
const showModes = computed(
  () =>
    (plugins.activeModes.length > 0 || isAgent.value) &&
    !messages.value.length &&
    conversation.value?.mode !== 'roleplay',
)
const folders = computed(() =>
  mode.value?.folder && conversation.value ? projects.foldersOf(conversation.value) : null,
)
const skills = useSkills(
  () => modeId.value,
  () => folders.value,
)

const commands = computed<SlashCommand[]>(() => {
  const id = modePlugin.value?.id
  return [
    ...skills.value.map((s) => ({ name: s.name, detail: s.description, text: `/${s.name} ` })),
    ...(isAgent.value
      ? PERMISSIONS.map(({ value, label }) => ({
          name: value,
          detail: `Switch to ${label}`,
          run: () => setPermission(value),
        }))
      : []),
    ...(id
      ? [
          {
            name: 'config',
            detail: `${modePlugin.value?.name} settings`,
            run: () => router.push(`/plugin/${id}`),
          },
        ]
      : []),
    ...plugins.menuCommands('composer').map((c) => ({
      name: c.id,
      detail: c.label,
      run: () =>
        plugins.runCommand(c.key, conversation.value ? { conversation: conversation.value } : {}),
    })),
  ]
})

const mentions = computed<MentionSource | null>(() => {
  if (!folders.value?.length) return null
  const workspace = createWorkspace(folders.value)
  return {
    find: (query) => findPaths(workspace, query),
    image: (path) => readImage(workspace, path),
  }
})

async function setMode(next: string) {
  const c = conversation.value
  if (c) {
    if (next === 'chat') return chats.update(c, { mode: 'chat', agent: null })
    const agent = {
      mode: next,
      root: c.agent?.root ?? '',
      permission: plugins.defaultPermission(next),
    }
    return chats.update(c, { mode: 'agent', agent })
  }
  if (next === 'chat') return
  const created = chats.create({ mode: next })
  created.webSearch = draftWebSearch.value
  await router.push(`/c/${created.id}`)
}

async function addFolder(c: Conversation): Promise<boolean> {
  const path = await pickFolder()
  if (path) await chats.addFolder(c, path)
  return !!path
}

async function setPermission(permission: Permission) {
  const c = conversation.value
  if (!c?.agent) return
  await chats.update(c, { agent: { ...c.agent, permission } })
  if (permission === 'auto') {
    toast('Auto mode', { description: 'Edits and commands run without asking.' })
  }
}

async function send(text: string, attachments: Attachment[]) {
  let c: Conversation | undefined = conversation.value
  if (!c) {
    c = chats.create()
    c.webSearch = draftWebSearch.value
    await router.push(`/c/${c.id}`)
  }
  try {
    if (folders.value?.length === 0 && !(await addFolder(c))) return
    if (!c.model && pickerModel.value) {
      await chats.update(c, { providerId: pickerProvider.value, model: pickerModel.value })
    }
    await chats.send(c, text, attachments)
  } catch (error) {
    reportError(error)
  }
}

function setModel(providerId: string, model: string) {
  const c = conversation.value
  if (c) chats.update(c, { providerId, model }).catch(reportError)
  else settings.savePrefs({ defaultProviderId: providerId, defaultModel: model }).catch(reportError)
}

function setWebSearch(value: boolean) {
  if (conversation.value) chats.update(conversation.value, { webSearch: value }).catch(reportError)
  else draftWebSearch.value = value
}

const pickerProvider = computed(
  () => conversation.value?.providerId ?? settings.defaultProvider?.id ?? null,
)
const pickerModel = computed(() => {
  if (conversation.value?.model) return conversation.value.model
  if (pickerProvider.value === settings.defaultProvider?.id) return settings.defaultModel
  const provider = settings.providerById(pickerProvider.value)
  return provider?.modelId ?? provider?.models[0] ?? null
})
</script>

<template>
  <div class="flex h-full min-w-0 flex-col">
    <PageHeader>
      <ModelPicker :provider-id="pickerProvider" :model="pickerModel" @change="setModel" />
      <Segmented
        v-if="showModes"
        :model-value="modeId"
        :options="modeOptions"
        label="Mode"
        @update:model-value="setMode($event).catch(reportError)"
      />
      <Select
        v-if="settings.workspaces.length && !messages.length && conversation?.mode !== 'roleplay'"
        :model-value="conversation?.workspaceId ?? undefined"
        @update:model-value="setWorkspace($event).catch(reportError)"
      >
        <SelectTrigger
          size="sm"
          class="w-auto max-w-48 border-0 shadow-none"
          aria-label="Workspace"
        >
          <SelectValue placeholder="Workspace" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem v-for="w in settings.workspaces" :key="w.id" :value="w.id">
            {{ w.name }}
          </SelectItem>
        </SelectContent>
      </Select>
      <Badge v-if="project" variant="secondary" as-child class="gap-1">
        <RouterLink :to="`/projects/${project.id}`"><FolderIcon /> {{ project.name }}</RouterLink>
      </Badge>
      <Badge v-if="conversation?.private" variant="secondary" class="animate-pop gap-1">
        <GhostIcon /> Private
      </Badge>
      <div class="ml-auto flex items-center gap-1">
        <ChatSettings v-if="conversation" :conversation="conversation" />
        <DropdownMenu v-if="conversation && !conversation.private">
          <DropdownMenuTrigger as-child>
            <Button size="icon-sm" variant="ghost" aria-label="More">
              <EllipsisIcon />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem
              @select="conversation && exportConversation(conversation).catch(reportError)"
            >
              <DownloadIcon /> Export
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </PageHeader>

    <MessageScrollerProvider
      v-if="conversation && messages.length"
      :key="conversation.id"
      auto-scroll
    >
      <MessageScroller class="min-h-0 flex-1">
        <MessageScrollerViewport>
          <MessageScrollerContent
            :class="chatWidth"
            class="mx-auto flex w-full flex-col gap-6 px-6 pt-4 pb-8"
          >
            <TransitionGroup name="msg">
              <MessageScrollerItem
                v-for="(m, i) in messages"
                :key="m.id"
                :message-id="m.id"
                :scroll-anchor="m.role === 'user'"
              >
                <ChatMessage
                  :conversation="conversation"
                  :message="m"
                  :last="i === messages.length - 1"
                  :streaming="running && i === messages.length - 1"
                  :name="character?.card.data.name"
                  :avatar="conversation.mode === 'roleplay' ? avatar : undefined"
                />
              </MessageScrollerItem>
            </TransitionGroup>
          </MessageScrollerContent>
        </MessageScrollerViewport>
        <MessageScrollerButton />
      </MessageScroller>
    </MessageScrollerProvider>

    <div
      v-else
      class="flex min-h-0 flex-1 flex-col items-center justify-center gap-6 overflow-y-auto px-6 pb-6 text-center"
    >
      <Mascot place="stage" class="animate-pop" />
      <div class="flex animate-rise flex-col items-center gap-2 animation-delay-80">
        <h1 v-if="greeting" class="text-2xl font-semibold tracking-tight text-balance">
          {{ greeting }}
        </h1>
        <p v-if="conversation?.private" class="text-sm text-muted-foreground">Not saved to disk.</p>
        <ul v-if="folders?.length" class="flex max-w-xl flex-wrap justify-center gap-1.5">
          <li
            v-for="path in folders"
            :key="path"
            class="flex min-w-0 items-center gap-1.5 rounded-full border bg-card px-3 py-1 font-mono text-xs text-muted-foreground"
          >
            <FolderIcon class="size-3.5 shrink-0" /><span class="truncate">{{ path }}</span>
          </li>
        </ul>
        <Button v-if="noProvider" class="press h-10 rounded-xl px-5" as-child>
          <RouterLink to="/settings">Add a provider</RouterLink>
        </Button>
      </div>
    </div>

    <div class="relative mx-auto w-full shrink-0 px-6 pb-5" :class="chatWidth">
      <Transition name="perch">
        <div
          v-if="conversation && messages.length"
          class="absolute right-14 bottom-full z-10"
          :class="settings.prefs.mascot === 'pixel' ? 'translate-y-2' : 'translate-y-1.5'"
        >
          <Mascot place="perch" />
        </div>
      </Transition>
      <div
        v-if="modeLocked"
        class="flex items-center justify-between gap-3 rounded-3xl border bg-card px-5 py-3"
      >
        <span class="text-sm text-muted-foreground">
          {{ modePlugin ? `${mode?.label} is off` : `The plugin for "${modeId}" is not installed` }}
        </span>
        <Button
          v-if="modePlugin"
          size="sm"
          class="rounded-full"
          @click="enableMode().catch(reportError)"
        >
          Enable {{ mode?.label }}
        </Button>
      </div>
      <Composer
        v-else
        :running="running"
        :can-search="settings.hasFirecrawlKey"
        :can-attach-images="canAttachImages"
        :private="conversation?.private"
        :commands="commands"
        :files="mentions"
        :web-search="conversation?.webSearch ?? draftWebSearch"
        :placeholder="
          mode?.folder
            ? 'Describe a task'
            : character
              ? `Message ${character.card.data.name}`
              : undefined
        "
        @update:web-search="setWebSearch"
        @send="(text, files) => void send(text, files)"
        @stop="props.id && chats.stop(props.id)"
      >
        <template v-if="conversation?.agent" #controls>
          <EnvironmentPicker
            v-if="mode?.folder"
            :conversation="conversation"
            :disabled="running"
            @add-folder="addFolder(conversation).catch(reportError)"
          />
          <Segmented
            :model-value="conversation.agent.permission"
            :options="PERMISSIONS"
            label="Permission"
            @update:model-value="setPermission($event).catch(reportError)"
          />
        </template>
      </Composer>
      <PluginAccessDialog v-model="approving" />
    </div>
  </div>
</template>
