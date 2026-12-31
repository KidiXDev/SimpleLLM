<script setup lang="ts">
import {
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CopyIcon,
  FastForwardIcon,
  GitBranchIcon,
  PencilIcon,
  RefreshCwIcon,
  TextSelectIcon,
  Trash2Icon,
} from '@lucide/vue'
import { useClipboard } from '@vueuse/core'
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'

import AgentRunView from '@/components/agent/AgentRunView.vue'
import { hasActivity } from '@/components/agent/toolInfo'
import ContextActions from '@/components/ContextActions.vue'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Bubble, BubbleContent } from '@/components/ui/bubble'
import { Button } from '@/components/ui/button'
import {
  Message,
  MessageAvatar,
  MessageContent,
  MessageFooter,
  MessageHeader,
} from '@/components/ui/message'
import { Textarea } from '@/components/ui/textarea'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { usePluginActions } from '@/composables/usePluginActions'
import type { Action } from '@/lib/actions'
import { reportError } from '@/lib/notify'
import { estimateTokens } from '@/lib/prompt'
import { usedTools } from '@/lib/steps'
import type { CreatedFile } from '@/lib/tools'
import { activeVariant, type Conversation, type Message as ChatMessage } from '@/lib/types'
import { useChats } from '@/stores/chats'

import AttachmentChips from './AttachmentChips.vue'
import ReplySteps from './ReplySteps.vue'
import TokenUsage from './TokenUsage.vue'
import WorkStatus from './WorkStatus.vue'

const props = defineProps<{
  conversation: Conversation
  message: ChatMessage
  last: boolean
  streaming: boolean
  name?: string | undefined
  avatar?: string | null | undefined
}>()
const emit = defineEmits<{ diff: [file?: string]; file: [file: CreatedFile] }>()

const chats = useChats()
const router = useRouter()
const pluginActions = usePluginActions()
const { copy, copied } = useClipboard({ legacy: true })

const variant = computed(() => activeVariant(props.message))
const isUser = computed(() => props.message.role === 'user')
const busy = computed(() => chats.isRunning(props.conversation.id))

const usageInHeader = computed(() => {
  const { run: agentRun } = variant.value
  return agentRun ? hasActivity(agentRun) : usedTools(variant.value)
})
const usage = computed(() => (usageInHeader.value ? undefined : variant.value.usage))

const estimatedTokens = computed(() => {
  if (usageInHeader.value) return undefined
  const { content, reasoning = '', tools = [], run: agentRun } = variant.value
  const texts = agentRun?.items.map((i) => (i.type === 'tool' ? i.args : i.text)) ?? []
  const written = [content, reasoning, ...tools.map((t) => t.args), ...texts].join('')
  return written ? estimateTokens([{ role: 'assistant', content: written }]) : undefined
})

const editing = ref(false)
const draft = ref('')

function startEdit() {
  draft.value = variant.value.content
  editing.value = true
}

async function saveEdit() {
  await chats.edit(props.conversation, props.message.id, draft.value)
  editing.value = false
}

async function branch() {
  const branched = await chats.fork(props.conversation, props.message.id)
  if (branched) await router.push(`/c/${branched.id}`)
}

const selection = ref('')
function captureSelection() {
  selection.value = window.getSelection()?.toString().trim() ?? ''
}

const canContinue = computed(() => !!variant.value.content || !!variant.value.run)

const actions = computed<Action[]>(() => {
  const reply = props.last && !isUser.value
  const list: Action[] = []
  if (selection.value) {
    const text = selection.value
    list.push({ label: 'Copy selection', icon: TextSelectIcon, run: () => copy(text) })
  }
  list.push(
    { label: 'Copy', icon: CopyIcon, run: () => copy(variant.value.content) },
    { label: 'Edit', icon: PencilIcon, disabled: busy.value, run: startEdit },
  )
  if (reply) {
    list.push(
      {
        label: 'Regenerate',
        icon: RefreshCwIcon,
        disabled: busy.value,
        run: regenerate,
      },
      {
        label: 'Continue',
        icon: FastForwardIcon,
        disabled: busy.value || !canContinue.value,
        run: () => chats.continueReply(props.conversation, props.message.id),
      },
    )
  }
  list.push({ label: 'Branch', icon: GitBranchIcon, disabled: busy.value, run: branch })
  list.push(...pluginActions('message', props.conversation, props.message.id))
  list.push({
    label: 'Delete',
    icon: Trash2Icon,
    destructive: true,
    separated: true,
    disabled: busy.value,
    run: () => chats.removeMessage(props.conversation, props.message.id),
  })
  return list
})

const run = (action: Promise<unknown>) => {
  action.catch((e: unknown) => console.error(e))
}

const regenerateOpen = ref(false)
const changedFiles = computed(() => {
  const r = variant.value.run
  return r?.changes && !r.reverted ? r.changes.length : 0
})

async function regenerate() {
  if (changedFiles.value) regenerateOpen.value = true
  else await chats.regenerate(props.conversation, props.message.id)
}

async function regenerateAfter(revert: boolean) {
  if (revert) await chats.revert(props.conversation, props.message.id)
  await chats.regenerate(props.conversation, props.message.id)
}
</script>

<template>
  <ContextActions
    :actions="actions"
    :disabled="editing"
    class="select-text"
    @open="captureSelection"
  >
    <Message :align="isUser ? 'end' : 'start'">
      <MessageAvatar v-if="!isUser && avatar !== undefined" class="size-8">
        <Avatar class="size-8">
          <AvatarImage v-if="avatar" :src="avatar" :alt="name ?? ''" />
          <AvatarFallback>{{ name?.slice(0, 1) }}</AvatarFallback>
        </Avatar>
      </MessageAvatar>
      <MessageContent>
        <MessageHeader v-if="!isUser && name">{{ name }}</MessageHeader>

        <div v-if="message.attachments?.length" class="flex flex-wrap justify-end gap-2">
          <template v-for="file in message.attachments" :key="file.name">
            <img
              v-if="'dataUrl' in file"
              :src="file.dataUrl"
              :alt="file.name"
              class="max-h-48 rounded-lg border object-cover"
            />
            <AttachmentChips v-else :files="[file]" />
          </template>
        </div>

        <div v-if="editing" class="flex w-full flex-col gap-2">
          <Textarea v-model="draft" class="max-h-[60vh] min-h-24" />
          <div class="flex justify-end gap-2">
            <Button size="sm" variant="ghost" @click="editing = false">Cancel</Button>
            <Button size="sm" @click="run(saveEdit())">Save</Button>
          </div>
        </div>

        <Bubble v-else-if="isUser" align="end" variant="muted">
          <BubbleContent
            class="rounded-2xl rounded-br-md bg-secondary px-4 py-2.5 text-[0.9375rem] leading-relaxed whitespace-pre-wrap text-secondary-foreground"
            >{{ variant.content }}</BubbleContent
          >
        </Bubble>

        <template v-else>
          <AgentRunView
            v-if="variant.run"
            :conversation="conversation"
            :message-id="message.id"
            :run="variant.run"
            :usage="variant.usage"
            :streaming="streaming"
            :last="last"
            @diff="emit('diff', $event)"
          />
          <ReplySteps
            v-else
            :variant="variant"
            :streaming="streaming"
            @file="emit('file', $event)"
          />
          <WorkStatus v-if="streaming" :variant="variant" :tokens="estimatedTokens" />
          <Bubble v-if="variant.error" variant="destructive">
            <BubbleContent>{{ variant.error }}</BubbleContent>
          </Bubble>
        </template>

        <MessageFooter
          v-if="!editing && !streaming"
          class="-ml-1.5 gap-0.5 text-muted-foreground opacity-0 transition-opacity duration-200 group-hover/message:opacity-100 focus-within:opacity-100"
          :class="last && !isUser && 'opacity-100'"
        >
          <template v-if="message.variants.length > 1 || (last && !isUser)">
            <Button
              size="icon-xs"
              variant="ghost"
              aria-label="Previous"
              :disabled="message.active === 0 || busy"
              @click="run(chats.swipe(conversation, message.id, -1))"
            >
              <ChevronLeftIcon />
            </Button>
            <span class="min-w-8 text-center text-xs tabular-nums"
              >{{ message.active + 1 }}/{{ message.variants.length }}</span
            >
            <Button
              size="icon-xs"
              variant="ghost"
              aria-label="Next"
              :disabled="busy || (message.active === message.variants.length - 1 && !last)"
              @click="run(chats.swipe(conversation, message.id, 1))"
            >
              <ChevronRightIcon />
            </Button>
          </template>
          <Tooltip>
            <TooltipTrigger as-child>
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label="Copy"
                @click="copy(variant.content)"
              >
                <CheckIcon v-if="copied" />
                <CopyIcon v-else />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Copy</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger as-child>
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label="Edit"
                :disabled="busy"
                @click="startEdit"
              >
                <PencilIcon />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Edit</TooltipContent>
          </Tooltip>
          <template v-if="last && !isUser">
            <Tooltip>
              <TooltipTrigger as-child>
                <Button
                  size="icon-xs"
                  variant="ghost"
                  aria-label="Regenerate"
                  :disabled="busy"
                  @click="run(regenerate())"
                >
                  <RefreshCwIcon />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Regenerate</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger as-child>
                <Button
                  size="icon-xs"
                  variant="ghost"
                  aria-label="Continue"
                  :disabled="busy || !canContinue"
                  @click="run(chats.continueReply(conversation, message.id))"
                >
                  <FastForwardIcon />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Continue</TooltipContent>
            </Tooltip>
          </template>
          <Tooltip>
            <TooltipTrigger as-child>
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label="Branch"
                :disabled="busy"
                @click="branch().catch(reportError)"
              >
                <GitBranchIcon />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Branch</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger as-child>
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label="Delete"
                :disabled="busy"
                @click="run(chats.removeMessage(conversation, message.id))"
              >
                <Trash2Icon />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Delete</TooltipContent>
          </Tooltip>
          <TokenUsage v-if="usage" :usage="usage" class="ml-1.5" />
        </MessageFooter>
      </MessageContent>
      <AlertDialog v-model:open="regenerateOpen">
        <AlertDialogContent class="data-[size=default]:sm:max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle>Revert file changes?</AlertDialogTitle>
            <AlertDialogDescription>
              This run changed {{ changedFiles }} {{ changedFiles === 1 ? 'file' : 'files' }}.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="outline" @click="regenerateAfter(false).catch(reportError)">
              Keep and regenerate
            </AlertDialogAction>
            <AlertDialogAction @click="regenerateAfter(true).catch(reportError)">
              Revert and regenerate
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Message>
  </ContextActions>
</template>
