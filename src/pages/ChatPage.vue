<script setup lang="ts">
import { DownloadIcon, EllipsisIcon, GhostIcon } from '@lucide/vue'
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { toast } from 'vue-sonner'

import ChatMessage from '@/components/chat/ChatMessage.vue'
import ChatSettings from '@/components/chat/ChatSettings.vue'
import Composer from '@/components/chat/Composer.vue'
import ModelPicker from '@/components/chat/ModelPicker.vue'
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
import { SidebarTrigger } from '@/components/ui/sidebar'
import { safeFileName, saveFile } from '@/lib/files'
import { reportError } from '@/lib/notify'
import type { Attachment, Conversation, Message } from '@/lib/types'
import { useCharacters } from '@/stores/characters'
import { useChats } from '@/stores/chats'
import { useSettings } from '@/stores/settings'

const props = defineProps<{ id?: string }>()

const router = useRouter()
const chats = useChats()
const settings = useSettings()
const characters = useCharacters()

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

const character = computed(() => characters.byId(conversation.value?.characterId ?? null))
const running = computed(() => (props.id ? chats.isRunning(props.id) : false))
const noProvider = computed(() => settings.providers.length === 0)

async function send(text: string, attachments: Attachment[]) {
  let c: Conversation | undefined = conversation.value
  if (!c) {
    c = chats.create()
    c.webSearch = draftWebSearch.value
    await router.push(`/c/${c.id}`)
  }
  await chats.send(c, text, attachments).catch(reportError)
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

async function exportChat() {
  const c = conversation.value
  if (!c) return
  const data = await chats.exportChat(c)
  if (await saveFile(`${safeFileName(c.title)}.json`, JSON.stringify(data, null, 2), 'json')) {
    toast.success('Chat exported')
  }
}

const pickerProvider = computed(
  () => conversation.value?.providerId ?? settings.defaultProvider?.id ?? null,
)
const pickerModel = computed(
  () =>
    conversation.value?.model ??
    (settings.prefs.defaultProviderId === pickerProvider.value
      ? settings.prefs.defaultModel
      : null) ??
    settings.defaultProvider?.models[0] ??
    null,
)
</script>

<template>
  <div class="flex h-svh min-w-0 flex-col">
    <header class="flex h-12 shrink-0 items-center gap-1 border-b px-2">
      <SidebarTrigger />
      <ModelPicker :provider-id="pickerProvider" :model="pickerModel" @change="setModel" />
      <Badge v-if="conversation?.private" variant="secondary" class="gap-1">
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
            <DropdownMenuItem @select="exportChat().catch(reportError)">
              <DownloadIcon /> Export
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>

    <MessageScrollerProvider v-if="conversation && messages.length" auto-scroll>
      <MessageScroller class="flex-1">
        <MessageScrollerViewport>
          <MessageScrollerContent class="mx-auto w-full max-w-3xl px-4 py-6">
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
                :avatar="conversation.mode === 'roleplay' ? (character?.avatar ?? null) : undefined"
              />
            </MessageScrollerItem>
          </MessageScrollerContent>
        </MessageScrollerViewport>
        <MessageScrollerButton />
      </MessageScroller>
    </MessageScrollerProvider>

    <div v-else class="flex flex-1 flex-col items-center justify-center gap-2 px-4 text-center">
      <GhostIcon v-if="conversation?.private" class="size-10 text-muted-foreground" />
      <h1 class="text-2xl font-semibold tracking-tight">
        {{ conversation?.private ? 'Private chat' : 'What can I help with?' }}
      </h1>
      <p v-if="conversation?.private" class="text-sm text-muted-foreground">Not saved to disk.</p>
      <Button v-if="noProvider" class="mt-2" as-child>
        <RouterLink to="/settings">Add a provider</RouterLink>
      </Button>
    </div>

    <div class="mx-auto w-full max-w-3xl shrink-0 px-4 pb-4">
      <Composer
        :running="running"
        :can-search="settings.hasFirecrawlKey"
        :private="conversation?.private"
        :web-search="conversation?.webSearch ?? draftWebSearch"
        :placeholder="character ? `Message ${character.card.data.name}` : undefined"
        @update:web-search="setWebSearch"
        @send="(text, files) => void send(text, files)"
        @stop="props.id && chats.stop(props.id)"
      />
    </div>
  </div>
</template>
