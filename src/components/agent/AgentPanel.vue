<script setup lang="ts">
import { ArrowUpDownIcon, FileDiffIcon, GaugeIcon, GitBranchIcon } from '@lucide/vue'
import { computedAsync, refDebounced, useWindowFocus } from '@vueuse/core'
import { computed } from 'vue'

import TokenUsage from '@/components/chat/TokenUsage.vue'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { reportError } from '@/lib/notify'
import { formatTokens } from '@/lib/numbers'
import { buildMessages, compactAt, estimateTokens } from '@/lib/prompt'
import { activeVariant, type Conversation, type Message, type Usage } from '@/lib/types'
import { addUsage } from '@/lib/usage'
import {
  checkpointRoots,
  folderStatus,
  listChanges,
  runSources,
  sumCounts,
  type ChangedFile,
} from '@/plugins/host/changes'
import { folderName } from '@/plugins/host/folders'
import { useProjects } from '@/stores/projects'
import { useSettings } from '@/stores/settings'

import DiffSidebar from './DiffSidebar.vue'
import type { DiffView } from './diffView'
import LineCounts from './LineCounts.vue'

const REFRESH_DELAY = 500

const props = defineProps<{
  conversation: Conversation
  messages: Message[]
  shown: boolean
  docked: boolean
  canSend: boolean
}>()
const emit = defineEmits<{ send: [text: string] }>()
const diff = defineModel<DiffView | null>('diff', { required: true })

const projects = useProjects()
const settings = useSettings()
const focused = useWindowFocus()

const runs = computed(() => props.messages.flatMap((m) => activeVariant(m).run ?? []))

const progress = computed(() => {
  const run = runs.value.at(-1)
  const finished = run?.items.filter((i) => i.type === 'tool' && i.result !== undefined).length
  const reverted = runs.value.filter((r) => r.reverted).length
  return [runs.value.length, run?.status, finished, reverted].join()
})
const settledProgress = refDebounced(progress, REFRESH_DELAY)

const roots = computed(() => {
  const chosen = projects.foldersOf(props.conversation)
  return chosen.length ? chosen : checkpointRoots(props.messages)
})

const status = computedAsync(async () => {
  const [folders] = [roots.value, focused.value, settledProgress.value]
  try {
    return await folderStatus(folders, props.messages)
  } catch (e) {
    console.warn('Could not list changes', e)
    return { branches: [], files: [] }
  }
})

const turnFiles = computedAsync<ChangedFile[] | undefined>(
  async () => {
    const id = diff.value?.messageId
    const message = id && props.messages.find((m) => m.id === id)
    return message ? listChanges(runSources(activeVariant(message).run)) : undefined
  },
  undefined,
  { onError: reportError },
)

const percent = new Intl.NumberFormat(undefined, { style: 'percent' })
const context = computed(() => {
  const { mode } = props.conversation
  const options = settings.chatOptions(props.conversation)
  const { contextTokens: limit, systemPrompt } = options
  const compact = Math.max(0, compactAt(options))
  const used =
    runs.value.findLast((r) => r.context !== undefined)?.context ??
    estimateTokens(buildMessages({ conversation: { mode, systemPrompt } }, props.messages))
  return {
    usedOfLimit: `${formatTokens(used)}/${formatTokens(limit)}`,
    autoCompact: `Auto compact at ${formatTokens(compact)}`,
    compactShare: compact / limit,
    used,
    free: Math.max(0, limit - used),
    share: Math.min(1, used / limit),
  }
})

const usage = computed(() =>
  props.messages
    .flatMap((m) => m.variants)
    .reduce<Usage | undefined>((sum, v) => (v.usage ? addUsage(sum, v.usage) : sum), undefined),
)
</script>

<template>
  <div v-if="shown" class="shrink-0 p-4 pt-1" :class="!docked && 'absolute top-0 right-0 z-10'">
    <section
      aria-label="Status"
      class="flex w-60 animate-rise flex-col gap-1 rounded-2xl border bg-card p-2 text-sm shadow-(--lift)"
    >
      <div
        v-for="{ root, branch } in status?.branches"
        :key="root"
        class="flex min-w-0 items-center gap-2 px-2 py-1.5"
        :title="`${root}: ${branch}`"
      >
        <GitBranchIcon class="size-4 shrink-0 text-muted-foreground" />
        <span v-if="roots.length > 1" class="max-w-20 shrink-0 truncate text-muted-foreground">{{
          folderName(root)
        }}</span>
        <span class="truncate" aria-label="Branch">{{ branch }}</span>
      </div>

      <button
        type="button"
        class="flex items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-muted disabled:pointer-events-none"
        :disabled="!status?.files.length"
        @click="diff = {}"
      >
        <FileDiffIcon class="size-4 shrink-0 text-muted-foreground" />
        <span class="flex-1">Changes</span>
        <template v-if="status?.files.length">
          <span class="text-xs text-muted-foreground tabular-nums">{{ status.files.length }}</span>
          <LineCounts :counts="sumCounts(status.files)" />
        </template>
        <span v-else-if="status" class="text-xs text-muted-foreground">None</span>
      </button>

      <div class="flex flex-col gap-1.5 px-2 py-1.5">
        <div class="flex items-center gap-2">
          <GaugeIcon class="size-4 shrink-0 text-muted-foreground" />
          <span class="flex-1">Context</span>
          <span class="text-xs text-muted-foreground tabular-nums">{{
            percent.format(context.share)
          }}</span>
        </div>
        <Tooltip>
          <TooltipTrigger as-child>
            <div class="relative -my-1.5 py-1.5">
              <div
                role="progressbar"
                aria-label="Context used"
                aria-valuemin="0"
                aria-valuemax="100"
                :aria-valuenow="Math.round(context.share * 100)"
                :aria-valuetext="`${context.usedOfLimit}, ${context.autoCompact}`"
                class="h-1.5 overflow-hidden rounded-full bg-muted"
              >
                <div
                  class="h-full rounded-full bg-primary transition-[width] duration-300 ease-out-expo"
                  :style="{ width: `${context.share * 100}%` }"
                />
              </div>
              <div
                class="absolute inset-y-0.5 w-0.5 -translate-x-1/2 rounded-full bg-foreground ring-1 ring-card"
                :style="{ left: `${context.compactShare * 100}%` }"
              />
            </div>
          </TooltipTrigger>
          <TooltipContent class="flex-col gap-0.5 tabular-nums">
            <span>{{ context.usedOfLimit }}</span>
            <span>{{ context.autoCompact }}</span>
          </TooltipContent>
        </Tooltip>
        <div class="flex justify-between text-xs text-muted-foreground tabular-nums">
          <span>{{ formatTokens(context.used) }} used</span>
          <span>{{ formatTokens(context.free) }} available</span>
        </div>
      </div>

      <div v-if="usage" class="flex flex-wrap items-center gap-2 px-2 py-1.5">
        <ArrowUpDownIcon class="size-4 shrink-0 text-muted-foreground" />
        <span class="flex-1">Tokens</span>
        <TokenUsage :usage="usage" class="ml-auto" />
      </div>
    </section>
  </div>

  <Teleport defer to="#side-panel">
    <DiffSidebar
      v-if="diff"
      :view="diff"
      :files="diff.messageId ? turnFiles : status?.files"
      :conversation-id="conversation.id"
      :can-send="canSend"
      @send="emit('send', $event)"
      @close="diff = null"
    />
  </Teleport>
</template>
