<script setup lang="ts">
import { CheckIcon, CircleIcon, FileIcon, LoaderCircleIcon, Undo2Icon } from '@lucide/vue'
import { computed, ref } from 'vue'

import ChainOfThought from '@/components/chat/ChainOfThought.vue'
import Markdown from '@/components/chat/Markdown.vue'
import TokenUsage from '@/components/chat/TokenUsage.vue'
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
import { Button } from '@/components/ui/button'
import { CodeBlock, CodeBlockContent } from '@/components/ui/code-block'
import { Collapsible, CollapsibleContent } from '@/components/ui/collapsible'
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from '@/components/ui/trace'
import { useModeIcon } from '@/composables/useModeIcon'
import { formatDuration } from '@/lib/duration'
import { hostname, openExternal } from '@/lib/links'
import { reportError } from '@/lib/notify'
import { parseSources, WEB_SEARCH } from '@/lib/tools'
import type { AgentRun, Conversation, Permission, RunItem, ToolItem, Usage } from '@/lib/types'
import { runSources, sumCounts } from '@/plugins/host/changes'
import { useChats } from '@/stores/chats'
import { usePlugins } from '@/stores/plugins'

import ApprovalCard from './ApprovalCard.vue'
import ContextMark from './ContextMark.vue'
import Elapsed from './Elapsed.vue'
import LineCounts from './LineCounts.vue'
import { fileDiff, hasActivity, parseArgs, toolInfo } from './toolInfo'
import ToolInput from './ToolInput.vue'

const props = defineProps<{
  conversation: Conversation
  messageId: string
  run: AgentRun
  usage: Usage | undefined
  streaming: boolean
  last: boolean
}>()
const emit = defineEmits<{ diff: [file?: string] }>()

const chats = useChats()
const plugins = usePlugins()
const modeIcon = useModeIcon()

type Segment =
  | { kind: 'text' | 'reasoning'; item: Extract<RunItem, { type: 'text' | 'reasoning' }> }
  | { kind: 'tools'; id: string; items: ToolItem[] }
  | { kind: 'summary'; id: string }

const segments = computed(() => {
  const out: Segment[] = []
  const summarized = props.run.summary ? (props.run.summaryTurn ?? -1) : Infinity
  for (const item of props.run.items) {
    if (item.turn > summarized && !out.some((s) => s.kind === 'summary')) {
      out.push({ kind: 'summary', id: 'summary' })
    }
    if (item.type !== 'tool') {
      if (item.text.trim()) out.push({ kind: item.type, item })
      continue
    }
    const prev = out.at(-1)
    if (prev?.kind === 'tools') prev.items.push(item)
    else out.push({ kind: 'tools', id: item.id, items: [item] })
  }
  return out
})

const compacting = computed(() => props.last && chats.compacting.has(props.conversation.id))
/** The summary covers the whole run, so its mark goes below the answer. */
const compacted = computed(
  () => !!props.run.summary && !segments.value.some((s) => s.kind === 'summary'),
)

const lastItem = computed(() => props.run.items.at(-1))
const failed = (item: ToolItem) => item.status === 'error' || item.status === 'denied'
const lineStatus = (item: ToolItem) =>
  item.status === 'running' ? 'running' : failed(item) ? 'error' : undefined

/** The text after the last step is the answer; it stays visible when the steps are collapsed. */
const answer = computed(() => {
  const last = segments.value.at(-1)
  return last?.kind === 'text' ? last.item : undefined
})
const activity = computed(() => (answer.value ? segments.value.slice(0, -1) : segments.value))

const awaiting = computed(() => props.run.items.some((i) => i.id in plugins.pending))
const toggled = ref<boolean>()
const open = computed(() => awaiting.value || (toggled.value ?? props.streaming))

const ENDED: Record<AgentRun['status'], { label: string; joiner: string }> = {
  running: { label: 'Working', joiner: 'for' },
  done: { label: 'Worked', joiner: 'for' },
  plan_ready: { label: 'Planned', joiner: 'for' },
  stopped: { label: 'Stopped', joiner: 'after' },
  interrupted: { label: 'Interrupted', joiner: 'after' },
  error: { label: 'Failed', joiner: 'after' },
}
const ended = computed(() => {
  const { label, joiner } = ENDED[props.run.status]
  const { elapsed } = props.run
  return elapsed === undefined ? label : `${label} ${joiner} ${formatDuration(elapsed)}`
})

const todosDone = computed(() => props.run.todos?.filter((t) => t.status === 'done').length ?? 0)
const showTodos = computed(
  () => !!props.run.todos?.length && (open.value || todosDone.value < props.run.todos.length),
)

const LIVE_LINES = 12
const expanded = ref<Record<string, boolean>>({})
const isLive = (item: ToolItem) =>
  item.name === 'run_command' && item.status === 'running' && !!item.result
const liveOutput = (item: ToolItem) => item.result?.split('\n').slice(-LIVE_LINES).join('\n')

function diffStats(item: ToolItem) {
  const diff = item.status === 'done' ? fileDiff(item) : null
  if (!diff) return null
  const count = (change: string) => diff.filter((l) => l.change === change).length
  return { added: count('added'), removed: count('removed') }
}

const sources = computed(() => {
  const found = new Map<string, string>()
  for (const item of props.run.items) {
    if (item.type !== 'tool' || item.status !== 'done') continue
    if (item.name === WEB_SEARCH) {
      for (const s of parseSources(item.result)) found.set(s.url, s.title || found.get(s.url) || '')
    }
    const url = item.name === 'web_fetch' ? parseArgs(item.args)['url'] : undefined
    if (typeof url === 'string') found.set(url, found.get(url) ?? '')
  }
  return [...found].map(([url, title]) => ({ url, title }))
})

const MAX_LISTED_FILES = 20
const revertOpen = ref(false)
const changes = computed(() => props.run.changes ?? [])
const changedLabel = computed(
  () => `${changes.value.length} ${changes.value.length === 1 ? 'file' : 'files'} changed`,
)

const counts = computed(() => props.run.counts ?? {})
const hasDiff = computed(() => runSources(props.run).length > 0)

async function approvePlan(permission: Permission) {
  const c = props.conversation
  if (!c.agent) return
  await chats.update(c, { agent: { ...c.agent, permission } })
  await chats.send(c, 'Plan approved. Implement it.')
}
</script>

<template>
  <div class="flex w-full min-w-0 flex-col gap-3">
    <Collapsible
      v-if="hasActivity(run)"
      :open="open"
      class="flex flex-col gap-3"
      @update:open="toggled = $event"
    >
      <Trace>
        <TraceCollapsibleTrigger>
          <TraceLine>
            <TraceIcon><component :is="modeIcon(conversation.agent?.mode)" /></TraceIcon>
            <TraceTitle v-if="streaming && run.startedAt">
              Working for <Elapsed :since="run.startedAt" :before="run.elapsed ?? 0" />
            </TraceTitle>
            <TraceTitle v-else>{{ ended }}</TraceTitle>
            <TokenUsage v-if="usage" :usage="usage" />
          </TraceLine>
        </TraceCollapsibleTrigger>
      </Trace>
      <CollapsibleContent class="flex flex-col gap-3 border-l pl-4">
        <template v-for="segment in activity" :key="'id' in segment ? segment.id : segment.item.id">
          <ContextMark v-if="segment.kind === 'summary'">Context summarized</ContextMark>
          <Markdown
            v-else-if="segment.kind === 'text'"
            :value="segment.item.text"
            :streaming="streaming && segment.item === lastItem"
          />
          <ChainOfThought
            v-else-if="segment.kind === 'reasoning'"
            :text="segment.item.text"
            :running="streaming && segment.item === lastItem"
          />
          <Trace v-else-if="segment.kind === 'tools'">
            <template v-for="item in segment.items" :key="item.id">
              <TraceCollapsible
                :open="expanded[item.id] ?? isLive(item)"
                @update:open="expanded[item.id] = $event"
              >
                <TraceCollapsibleTrigger>
                  <TraceLine :status="lineStatus(item)">
                    <TraceIcon><component :is="toolInfo(item).icon" /></TraceIcon>
                    <TraceTitle
                      class="truncate"
                      :class="item.name === 'run_command' && 'font-mono text-xs'"
                      >{{ toolInfo(item).title }}</TraceTitle
                    >
                    <LineCounts :counts="diffStats(item)" />
                  </TraceLine>
                </TraceCollapsibleTrigger>
                <TraceCollapsibleContent>
                  <ToolInput v-if="diffStats(item)" :item="item" />
                  <CodeBlock v-else size="sm" :variant="failed(item) ? 'destructive' : 'default'">
                    <CodeBlockContent wrap class="max-h-72">{{
                      isLive(item) ? liveOutput(item) : (item.result ?? item.args)
                    }}</CodeBlockContent>
                  </CodeBlock>
                </TraceCollapsibleContent>
              </TraceCollapsible>
              <ApprovalCard
                v-if="item.status === 'awaiting' && item.id in plugins.pending"
                :item="item"
              />
            </template>
          </Trace>
        </template>
      </CollapsibleContent>
    </Collapsible>
    <span v-else-if="!streaming && run.status !== 'done'" class="text-sm text-muted-foreground">{{
      ended
    }}</span>

    <div v-if="showTodos" class="flex flex-col gap-1.5 rounded-xl border bg-card px-3 py-2.5">
      <span class="text-xs text-muted-foreground tabular-nums"
        >Tasks {{ todosDone }}/{{ run.todos?.length }}</span
      >
      <ul class="flex flex-col gap-1">
        <li
          v-for="(todo, i) in run.todos"
          :key="i"
          class="flex items-start gap-2 text-sm"
          :class="todo.status === 'done' && 'text-muted-foreground line-through'"
        >
          <CheckIcon v-if="todo.status === 'done'" class="mt-0.5 size-4 shrink-0" />
          <LoaderCircleIcon
            v-else-if="todo.status === 'active' && streaming"
            class="mt-0.5 size-4 shrink-0 animate-spin text-primary"
          />
          <CircleIcon v-else class="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          {{ todo.text }}
        </li>
      </ul>
    </div>

    <Markdown v-if="answer" :value="answer.text" :streaming="streaming" />

    <div
      v-if="run.status === 'plan_ready' && run.plan"
      class="flex flex-col gap-3 rounded-xl border bg-card p-4"
    >
      <Markdown :value="run.plan" :streaming="false" />
      <div v-if="last && !streaming" class="flex gap-2">
        <Button size="sm" class="rounded-lg" @click="approvePlan('auto').catch(reportError)">
          Run (Auto)
        </Button>
        <Button
          size="sm"
          variant="outline"
          class="rounded-lg"
          @click="approvePlan('manual').catch(reportError)"
        >
          Run (Manual)
        </Button>
      </div>
    </div>

    <ul v-if="sources.length && !streaming" class="flex flex-wrap gap-1.5" aria-label="Sources">
      <li v-for="s in sources" :key="s.url" class="min-w-0">
        <a
          :href="s.url"
          :title="s.url"
          class="block max-w-64 truncate rounded-full border px-2.5 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
          @click.prevent="openExternal(s.url)"
          >{{ s.title || hostname(s.url) }}</a
        >
      </li>
    </ul>

    <div
      v-if="changes.length && !streaming"
      class="flex flex-col gap-1.5 rounded-xl border bg-card px-3 py-2"
    >
      <div class="flex min-h-8 items-center justify-between gap-3">
        <component
          :is="hasDiff ? 'button' : 'span'"
          :type="hasDiff ? 'button' : undefined"
          class="flex items-center gap-2 text-sm"
          :class="[
            run.reverted && 'text-muted-foreground line-through',
            hasDiff && 'underline-offset-4 hover:underline',
          ]"
          @click="hasDiff && emit('diff')"
        >
          {{ changedLabel }}
          <LineCounts v-if="hasDiff" :counts="sumCounts(Object.values(counts))" />
        </component>
        <span v-if="run.reverted" class="text-xs text-muted-foreground">Reverted</span>
        <Button
          v-else
          size="sm"
          variant="ghost"
          class="rounded-lg"
          :disabled="chats.isRunning(conversation.id)"
          @click="revertOpen = true"
        >
          <Undo2Icon /> Revert
        </Button>
      </div>
      <ul class="flex flex-col gap-0.5 font-mono text-xs text-muted-foreground">
        <li v-for="file in changes.slice(0, MAX_LISTED_FILES)" :key="file">
          <button
            type="button"
            class="-mx-1.5 flex w-[calc(100%+0.75rem)] items-center gap-2 rounded-md px-1.5 py-0.5 text-left enabled:hover:bg-muted enabled:hover:text-foreground"
            :disabled="!hasDiff"
            @click="emit('diff', file)"
          >
            <FileIcon class="size-3.5 shrink-0" /><span class="truncate">{{ file }}</span>
            <LineCounts v-if="counts[file]" :counts="counts[file]" class="ml-auto" />
          </button>
        </li>
        <li v-if="changes.length > MAX_LISTED_FILES">
          +{{ changes.length - MAX_LISTED_FILES }} more
        </li>
      </ul>
    </div>

    <ContextMark v-if="compacting">
      <span class="shimmer">Summarizing context</span>
    </ContextMark>
    <ContextMark v-else-if="compacted">Context summarized</ContextMark>

    <AlertDialog v-model:open="revertOpen">
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Revert {{ changedLabel.replace(' changed', '') }}?</AlertDialogTitle>
          <AlertDialogDescription>
            They return to how they were before this run, including edits made since.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction @click="chats.revert(conversation, messageId).catch(reportError)">
            Revert
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
</template>
