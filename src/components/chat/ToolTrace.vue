<script setup lang="ts">
import { GlobeIcon, WrenchIcon } from '@lucide/vue'
import { computed, ref } from 'vue'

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
import { hostname as host, openExternal } from '@/lib/links'
import { parseSources, WEB_SEARCH } from '@/lib/tools'
import type { ToolStep } from '@/lib/types'
import { useSettings } from '@/stores/settings'

const props = defineProps<{ step: ToolStep; running: boolean }>()

const settings = useSettings()
const open = ref<boolean>()

const failed = computed(() => props.step.result?.startsWith('{"error"') ?? false)

const searchTitle = computed(() => {
  const label = props.running ? 'Searching' : 'Searched'
  try {
    const { query } = JSON.parse(props.step.args) as { query?: string }
    return query ? `${label} “${query}”` : label
  } catch {
    return label
  }
})
</script>

<template>
  <Trace>
    <TraceCollapsible
      :open="open ?? (settings.prefs.reasoningView === 'verbose' && !!step.result)"
      @update:open="open = $event"
    >
      <TraceCollapsibleTrigger>
        <TraceLine :status="running ? 'running' : failed ? 'error' : undefined">
          <TraceIcon>
            <GlobeIcon v-if="step.name === WEB_SEARCH" />
            <WrenchIcon v-else />
          </TraceIcon>
          <TraceTitle>{{ step.name === WEB_SEARCH ? searchTitle : step.name }}</TraceTitle>
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent>
        <ul v-if="step.name === WEB_SEARCH && !failed" class="flex flex-col gap-1.5">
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
        <CodeBlock v-else size="sm" :variant="failed ? 'destructive' : 'default'">
          <CodeBlockContent wrap class="max-h-64">{{ step.result ?? step.args }}</CodeBlockContent>
        </CodeBlock>
      </TraceCollapsibleContent>
    </TraceCollapsible>
  </Trace>
</template>
