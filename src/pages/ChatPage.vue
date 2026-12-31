<script setup lang="ts">
import {
  BrainIcon,
  DownloadIcon,
  EllipsisIcon,
  FolderIcon,
  GhostIcon,
  PanelRightIcon,
  ShieldCheckIcon,
} from '@lucide/vue'
import { useElementSize, useMediaQuery } from '@vueuse/core'
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue'
import { useRouter } from 'vue-router'
import { toast } from 'vue-sonner'

import AgentPanel from '@/components/agent/AgentPanel.vue'
import type { DiffView } from '@/components/agent/diffView'
import EnvironmentPicker from '@/components/agent/EnvironmentPicker.vue'
import TaskList from '@/components/agent/TaskList.vue'
import ChatMessage from '@/components/chat/ChatMessage.vue'
import ChatSettings from '@/components/chat/ChatSettings.vue'
import Composer, { type MentionSource, type SlashCommand } from '@/components/chat/Composer.vue'
import ComposerSelect from '@/components/chat/ComposerSelect.vue'
import FilePanel from '@/components/chat/FilePanel.vue'
import ModelPicker from '@/components/chat/ModelPicker.vue'
import PageHeader from '@/components/PageHeader.vue'
import Mascot from '@/components/pet/Mascot.vue'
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
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useCharacterAvatar } from '@/composables/useCharacterAvatar'
import { useSkills } from '@/composables/useSkills'
import { exportConversation } from '@/lib/exports'
import { pickFolder } from '@/lib/files'
import { reportError } from '@/lib/notify'
import type { CreatedFile } from '@/lib/tools'
import {
  activeVariant,
  EFFORTS,
  providerModelIds,
  type Attachment,
  type Conversation,
  type Message,
  type Permission,
} from '@/lib/types'
import { openWorkspace } from '@/plugins/host/temp'
import { findPaths, readImage } from '@/plugins/host/tools'
import { useCharacters } from '@/stores/characters'
import { useChats } from '@/stores/chats'
import { usePlugins } from '@/stores/plugins'
import { useProjects } from '@/stores/projects'
import { CHAT_WIDTHS, REASONING_VIEWS, useSettings } from '@/stores/settings'

const props = defineProps<{ id?: string }>()

const PERMISSIONS = [
  { value: 'auto', label: 'Auto' },
  { value: 'manual', label: 'Manual' },
  { value: 'plan', label: 'Plan' },
] as const satisfies readonly { value: Permission; label: string }[]

const DEFAULT_EFFORT = 'default'
const EFFORT_OPTIONS = [DEFAULT_EFFORT, ...EFFORTS].map((value) => ({
  value,
  label: value === 'xhigh' ? 'Extra high' : value.charAt(0).toUpperCase() + value.slice(1),
}))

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
const options = computed(() =>
  settings.chatOptions({ mode: 'chat', ...conversation.value, providerId: pickerProvider.value }),
)
const webSearch = computed(() => options.value.webSearch)

async function show(id: string) {
  await router.push(`/c/${id}`)
  await nextTick()
}

async function openChat(): Promise<Conversation> {
  if (conversation.value) return conversation.value
  const { id } = chats.create()
  const created = chats.byId(id)
  if (!created) throw new Error('Could not create a chat')
  await show(id)
  return created
}

async function setWorkspace(id: unknown) {
  if (typeof id === 'string') await chats.applyWorkspace(await openChat(), id)
}

const character = computed(() => characters.byId(conversation.value?.characterId ?? null))
const avatar = useCharacterAvatar(() => character.value?.id)
const running = computed(() => (props.id ? chats.isRunning(props.id) : false))
const replying = computed(() => running.value && !chats.compacting.has(props.id ?? ''))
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

const tasks = computed(() => {
  const message = messages.value.findLast((m) => activeVariant(m).run?.todos?.length)
  if (!message) return undefined
  return {
    todos: activeVariant(message).run?.todos ?? [],
    live: replying.value && message === messages.value.at(-1),
  }
})

const approving = ref<string | null>(null)

async function enableMode() {
  const id = modePlugin.value?.id
  if (!id) return
  if (plugins.missing(id).length) approving.value = id
  else await plugins.setEnabled(id, true)
}
const folders = computed(() =>
  mode.value?.folder && conversation.value ? projects.foldersOf(conversation.value) : null,
)
const skills = useSkills(
  () => modeId.value,
  () => folders.value,
)

const diff = ref<DiffView | null>(null)
const openFile = ref<CreatedFile | null>(null)
watch(
  () => props.id,
  () => {
    diff.value = null
    openFile.value = null
  },
)

const roomForDiff = useMediaQuery('(min-width: 64rem)')

const MIN_WIDTH_WITH_PANEL = 720
const { width: chatAreaWidth } = useElementSize(useTemplateRef('chatArea'))
const roomForPanel = computed(() => chatAreaWidth.value >= MIN_WIDTH_WITH_PANEL)
const panelOverChat = ref(false)
watch([roomForPanel, diff], () => (panelOverChat.value = false))
const panelShown = computed(() =>
  roomForPanel.value ? settings.prefs.agentPanel : panelOverChat.value,
)

async function togglePanel() {
  if (roomForPanel.value) await settings.savePrefs({ agentPanel: !settings.prefs.agentPanel })
  else panelOverChat.value = !panelOverChat.value
}

const chatCommands = computed<SlashCommand[]>(() => {
  const c = conversation.value
  if (!c || !messages.value.length) return []
  return [
    { name: 'copy', detail: 'Copy the last reply', run: copyReply },
    ...(isAgent.value
      ? [{ name: 'compact', detail: 'Summarize the chat so far', run: () => chats.compact(c) }]
      : []),
    {
      name: 'rename',
      detail: 'Rename the chat',
      input: true,
      run: async (title) => {
        if (!title.trim()) throw new Error('/rename needs a title')
        await chats.update(c, { title: title.trim() })
      },
    },
    ...(c.private
      ? []
      : [{ name: 'export', detail: 'Save the chat to a file', run: () => exportConversation(c) }]),
  ]
})

const commands = computed<SlashCommand[]>(() => {
  const id = modePlugin.value?.id
  return [
    ...skills.value.map((s) => ({ name: s.name, detail: s.description, text: `/${s.name} ` })),
    {
      name: 'model',
      detail: 'Change the model',
      options: settings.providers.flatMap((p) =>
        providerModelIds(p).map((m) => ({ name: m, detail: p.name, run: () => setModel(p.id, m) })),
      ),
    },
    {
      name: 'effort',
      detail: 'Change the reasoning effort',
      options: EFFORT_OPTIONS.map(({ value }) => ({ name: value, run: () => setEffort(value) })),
    },
    {
      name: 'view',
      detail: 'Change the reasoning display',
      options: REASONING_VIEWS.map(({ value }) => ({
        name: value,
        run: () => settings.savePrefs({ reasoningView: value }),
      })),
    },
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
    { name: 'new', detail: 'Start a new chat', run: newChat },
    ...(settings.canSearch
      ? [
          {
            name: 'search',
            detail: `Turn web search ${webSearch.value ? 'off' : 'on'}`,
            run: () => setWebSearch(!webSearch.value),
          },
        ]
      : []),
    ...chatCommands.value,
    ...plugins.menuCommands('composer').map((c) => ({
      name: c.id,
      detail: c.label,
      run: () =>
        plugins.runCommand(c.key, conversation.value ? { conversation: conversation.value } : {}),
    })),
  ]
})

const mentions = computed<MentionSource | null>(() => {
  const c = conversation.value
  if (!c || !folders.value) return null
  return {
    find: async (query) => findPaths(await openWorkspace(c), query),
    image: async (path) => readImage(await openWorkspace(c), path),
  }
})

async function addFolder(c: Conversation) {
  const path = await pickFolder()
  if (path) await chats.addFolder(c, path)
}

async function newChat() {
  const c = conversation.value
  const next = chats.create({
    mode: modeId.value,
    projectId: c?.projectId ?? null,
    private: c?.private ?? false,
    ...(c?.characterId ? { characterId: c.characterId } : {}),
  })
  if (next.agent && c?.agent) next.agent.root = c.agent.root
  await show(next.id)
}

async function startPrivate() {
  await show(chats.create({ private: true }).id)
}

async function copyReply() {
  const reply = messages.value.findLast((m) => m.role === 'assistant')
  await navigator.clipboard.writeText(reply ? activeVariant(reply).content : '')
  toast.success('Copied')
}

async function setEffort(value: string) {
  const c = await openChat()
  const { reasoning_effort: _, ...params } = c.params
  const effort = EFFORTS.find((e) => e === value)
  await chats.update(c, { params: effort ? { ...params, reasoning_effort: effort } : params })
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
  try {
    const c = await openChat()
    if (!c.model && pickerModel.value) {
      await chats.update(c, { providerId: pickerProvider.value, model: pickerModel.value })
    }
    await chats.send(c, text, attachments)
  } catch (error) {
    reportError(error)
  }
}

function sendReview(text: string) {
  if (!roomForDiff.value) diff.value = null
  void send(text, [])
}

function setModel(providerId: string, model: string) {
  const c = conversation.value
  if (c) chats.update(c, { providerId, model }).catch(reportError)
  else settings.savePrefs({ defaultProviderId: providerId, defaultModel: model }).catch(reportError)
}

async function setWebSearch(on: boolean) {
  await chats.update(await openChat(), { webSearch: on })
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
      <div class="ml-auto flex shrink-0 items-center gap-1">
        <EnvironmentPicker
          v-if="conversation?.agent && mode?.folder"
          :conversation="conversation"
          :disabled="running"
          @add-folder="addFolder(conversation).catch(reportError)"
        />
        <Button
          v-if="conversation && mode?.folder"
          size="icon-sm"
          variant="ghost"
          aria-label="Status"
          :aria-pressed="panelShown"
          @click="togglePanel().catch(reportError)"
        >
          <PanelRightIcon />
        </Button>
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
        <Tooltip>
          <TooltipTrigger as-child>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label="Private chat"
              @click="startPrivate().catch(reportError)"
            >
              <GhostIcon />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Private chat</TooltipContent>
        </Tooltip>
      </div>
    </PageHeader>

    <div class="relative flex min-h-0 flex-1">
      <div ref="chatArea" class="relative flex min-w-0 flex-1">
        <div class="flex min-w-0 flex-1 flex-col">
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
                        :streaming="replying && i === messages.length - 1"
                        :name="character?.card.data.name"
                        :avatar="conversation.mode === 'roleplay' ? avatar : undefined"
                        @diff="diff = { messageId: m.id, ...($event ? { file: $event } : {}) }"
                        @file="openFile = $event"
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
              <p v-if="conversation?.private" class="text-sm text-muted-foreground">
                Not saved to disk.
              </p>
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
            <TaskList
              v-if="conversation && tasks"
              :key="conversation.id"
              :todos="tasks.todos"
              :live="tasks.live"
              class="mb-2"
            />
            <div
              v-if="modeLocked"
              class="flex items-center justify-between gap-3 rounded-3xl border bg-card px-5 py-3"
            >
              <span class="text-sm text-muted-foreground">
                {{
                  modePlugin
                    ? `${mode?.label} is off`
                    : `The plugin for "${modeId}" is not installed`
                }}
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
              :can-search="settings.canSearch"
              :can-attach-images="options.vision"
              :private="conversation?.private"
              :commands="commands"
              :files="mentions"
              :web-search="webSearch"
              :placeholder="
                mode?.folder
                  ? 'Describe a task'
                  : character
                    ? `Message ${character.card.data.name}`
                    : undefined
              "
              @update:web-search="setWebSearch($event).catch(reportError)"
              @send="(text, files) => void send(text, files)"
              @stop="props.id && chats.stop(props.id)"
            >
              <template #controls>
                <ComposerSelect
                  v-if="conversation?.agent"
                  :model-value="conversation.agent.permission"
                  :options="PERMISSIONS"
                  label="Permission"
                  :icon="ShieldCheckIcon"
                  @update:model-value="setPermission($event).catch(reportError)"
                />
                <ComposerSelect
                  :model-value="conversation?.params.reasoning_effort ?? DEFAULT_EFFORT"
                  :options="EFFORT_OPTIONS"
                  label="Reasoning effort"
                  :icon="BrainIcon"
                  @update:model-value="setEffort($event).catch(reportError)"
                />
              </template>
            </Composer>
            <PluginAccessDialog v-model="approving" />
          </div>
        </div>
        <AgentPanel
          v-if="conversation && mode?.folder"
          :key="conversation.id"
          v-model:diff="diff"
          :conversation="conversation"
          :messages="messages"
          :shown="panelShown"
          :docked="roomForPanel"
          :can-send="!running && !modeLocked"
          @send="sendReview"
        />
      </div>
      <div id="side-panel" class="contents" />
      <FilePanel v-if="openFile" :file="openFile" @close="openFile = null" />
    </div>
  </div>
</template>
