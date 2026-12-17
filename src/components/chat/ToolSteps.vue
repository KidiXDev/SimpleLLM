<script setup lang="ts">
import { GlobeIcon, WrenchIcon } from '@lucide/vue'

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
import { openExternal } from '@/lib/links'
import { parseSources, WEB_SEARCH } from '@/lib/tools'
import type { ToolStep } from '@/lib/types'

defineProps<{ steps: ToolStep[] }>()

function query(step: ToolStep): string {
  try {
    return (JSON.parse(step.args) as { query?: string }).query ?? ''
  } catch {
    return step.args
  }
}

const failed = (step: ToolStep) => step.result?.startsWith('{"error"') ?? false
function host(url: string): string {
  try {
    return new URL(url).hostname
  } catch {
    return url
  }
}
</script>

<template>
  <Trace>
    <TraceCollapsible v-for="step in steps" :key="step.id">
      <TraceCollapsibleTrigger>
        <TraceLine
          :status="step.result === undefined ? 'running' : failed(step) ? 'error' : undefined"
        >
          <TraceIcon>
            <GlobeIcon v-if="step.name === WEB_SEARCH" />
            <WrenchIcon v-else />
          </TraceIcon>
          <TraceTitle v-if="step.name === WEB_SEARCH">
            {{ step.result === undefined ? 'Searching' : 'Searched' }} “{{ query(step) }}”
          </TraceTitle>
          <TraceTitle v-else>{{ step.name }}</TraceTitle>
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent>
        <ul v-if="step.name === WEB_SEARCH && !failed(step)" class="flex flex-col gap-1.5">
          <li v-for="source in parseSources(step.result)" :key="source.url" class="min-w-0">
            <a
              :href="source.url"
              class="block truncate hover:text-foreground"
              @click.prevent="openExternal(source.url)"
            >
              <span class="text-foreground">{{ source.title || host(source.url) }}</span>
              <span class="ml-2 text-xs">{{ host(source.url) }}</span>
            </a>
          </li>
        </ul>
        <CodeBlock v-else size="sm" :variant="failed(step) ? 'destructive' : 'default'">
          <CodeBlockContent wrap class="max-h-64">{{ step.result ?? step.args }}</CodeBlockContent>
        </CodeBlock>
      </TraceCollapsibleContent>
    </TraceCollapsible>
  </Trace>
</template>
