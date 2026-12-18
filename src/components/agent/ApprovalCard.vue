<script setup lang="ts">
import { TriangleAlertIcon } from '@lucide/vue'
import { computed, ref } from 'vue'

import { Button } from '@/components/ui/button'
import {
  CodeBlock,
  CodeBlockContent,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle,
} from '@/components/ui/code-block'
import { Input } from '@/components/ui/input'
import type { ToolItem } from '@/lib/types'
import { usePlugins, type Answer } from '@/stores/plugins'

import { parseArgs } from './toolInfo'

const props = defineProps<{ item: ToolItem }>()

const plugins = usePlugins()
const feedback = ref('')
const args = computed(() => parseArgs(props.item.args))
const str = (key: string) => {
  const v = args.value[key]
  return typeof v === 'string' ? v : ''
}
const lines = (text: string) => text.split('\n')

const answer = (value: Answer) =>
  plugins.answer(props.item.id, value, value === 'deny' ? feedback.value.trim() : undefined)
</script>

<template>
  <div class="flex flex-col gap-2.5 rounded-xl border bg-card p-3">
    <p
      v-for="reason in item.approval?.reasons"
      :key="reason"
      class="flex items-center gap-1.5 text-sm text-destructive"
    >
      <TriangleAlertIcon class="size-4 shrink-0" /> {{ reason }}
    </p>
    <CodeBlock v-if="item.name === 'edit_file'" size="sm">
      <CodeBlockHeader>
        <CodeBlockTitle>
          {{ str('path') }}{{ args['replace_all'] === true ? ' · all matches' : '' }}
        </CodeBlockTitle>
      </CodeBlockHeader>
      <CodeBlockContent wrap class="max-h-72">
        <CodeBlockLine
          v-for="(line, i) in lines(str('old_string'))"
          :key="`o${i}`"
          variant="removed"
          >{{ line }}</CodeBlockLine
        >
        <CodeBlockLine
          v-for="(line, i) in lines(str('new_string'))"
          :key="`n${i}`"
          variant="added"
          >{{ line }}</CodeBlockLine
        >
      </CodeBlockContent>
    </CodeBlock>
    <CodeBlock v-else-if="item.name === 'write_file'" size="sm">
      <CodeBlockHeader><CodeBlockTitle>{{ str('path') }}</CodeBlockTitle></CodeBlockHeader>
      <CodeBlockContent wrap class="max-h-72">{{ str('content') }}</CodeBlockContent>
    </CodeBlock>
    <CodeBlock v-else size="sm">
      <CodeBlockContent wrap class="max-h-48">{{
        str('command') || str('url') || str('path') || item.args
      }}</CodeBlockContent>
    </CodeBlock>
    <div class="flex flex-wrap items-center gap-2">
      <Button size="sm" class="rounded-lg" @click="answer('allow')">Allow</Button>
      <Button
        v-if="item.approval?.always"
        size="sm"
        variant="outline"
        class="rounded-lg"
        @click="answer('always')"
      >
        Always allow
      </Button>
      <Input
        v-model="feedback"
        class="h-8 min-w-40 flex-1"
        placeholder="Tell the agent what to do instead"
        aria-label="Feedback"
        @keydown.enter="answer('deny')"
      />
      <Button size="sm" variant="ghost" class="rounded-lg" @click="answer('deny')">Deny</Button>
    </div>
  </div>
</template>
