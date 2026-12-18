<script setup lang="ts">
import { CheckIcon, CircleIcon, LoaderCircleIcon, Undo2Icon } from '@lucide/vue'
import { computed, ref } from 'vue'

import ChainOfThought from '@/components/chat/ChainOfThought.vue'
import Markdown from '@/components/chat/Markdown.vue'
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
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from '@/components/ui/trace'
import { hostname, openExternal } from '@/lib/links'
import { reportError } from '@/lib/notify'
import { parseSources, WEB_SEARCH } from '@/lib/tools'
import type { AgentRun, Conversation, Permission, RunItem, ToolItem } from '@/lib/types'
import { useChats } from '@/stores/chats'
import { usePlugins } from '@/stores/plugins'

import ApprovalCard from './ApprovalCard.vue'
import { parseArgs, toolInfo } from './toolInfo'

const props = defineProps<{
  conversation: Conversation
  messageId: string
  run: AgentRun
  streaming: boolean
  last: boolean
}>()

const chats = useChats()
const plugins = usePlugins()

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

const lastItem = computed(() => props.run.items.at(-1))
const failed = (item: ToolItem) => item.status === 'error' || item.status === 'denied'
const lineStatus = (item: ToolItem) =>
  item.status === 'running' ? 'running' : failed(item) ? 'error' : undefined

const STOPPED: Partial<Record<AgentRun['status'], string>> = {
  stopped: 'Stopped',
  interrupted: 'Interrupted',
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

async function approvePlan(permission: Permission) {
  const c = props.conversation
  if (!c.agent) return
  await chats.update(c, { agent: { ...c.agent, permission } })
  await chats.send(c, 'Plan approved. Implement it.')
}
</script>

<template>
  <div class="flex w-full min-w-0 flex-col gap-3">
    <ul v-if="run.todos?.length" class="flex flex-col gap-1 rounded-xl border bg-card px-3 py-2.5">
      <li
        v-for="(todo, i) in run.todos"
        :key="i"
        class="flex items-start gap-2 text-sm"
        :class="todo.status === 'done' && 'text-muted-foreground line-through'"
      >
        <CheckIcon v-if="todo.status === 'done'" class="mt-0.5 size-4 shrink-0" />
        <LoaderCircleIcon
          v-else-if="todo.status === 'active'"
          class="mt-0.5 size-4 shrink-0 text-primary"
          :class="streaming && 'animate-spin'"
        />
        <CircleIcon v-else class="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        {{ todo.text }}
      </li>
    </ul>

    <template v-for="segment in segments" :key="'id' in segment ? segment.id : segment.item.id">
      <p
        v-if="segment.kind === 'summary'"
        class="flex items-center gap-3 text-xs text-muted-foreground"
      >
        <span class="h-px flex-1 bg-border" />Context summarized<span
          class="h-px flex-1 bg-border"
        />
      </p>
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
          <TraceCollapsible>
            <TraceCollapsibleTrigger>
              <TraceLine :status="lineStatus(item)">
                <TraceIcon><component :is="toolInfo(item).icon" /></TraceIcon>
                <TraceTitle
                  class="truncate"
                  :class="item.name === 'run_command' && 'font-mono text-xs'"
                  >{{ toolInfo(item).title }}</TraceTitle
                >
              </TraceLine>
            </TraceCollapsibleTrigger>
            <TraceCollapsibleContent>
              <CodeBlock size="sm" :variant="failed(item) ? 'destructive' : 'default'">
                <CodeBlockContent wrap class="max-h-72">{{
                  item.result ?? item.args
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

    <span v-if="STOPPED[run.status]" class="text-sm text-muted-foreground">{{
      STOPPED[run.status]
    }}</span>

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
        <span class="text-sm" :class="run.reverted && 'text-muted-foreground line-through'">{{
          changedLabel
        }}</span>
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
        <li v-for="file in changes.slice(0, MAX_LISTED_FILES)" :key="file" class="truncate">
          {{ file }}
        </li>
        <li v-if="changes.length > MAX_LISTED_FILES">
          +{{ changes.length - MAX_LISTED_FILES }} more
        </li>
      </ul>
    </div>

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
