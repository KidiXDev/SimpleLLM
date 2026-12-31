<script setup lang="ts">
import { BotIcon } from '@lucide/vue'
import { computed, ref } from 'vue'

import { formatDuration } from '@/lib/duration'
import { replySteps, usedTools, type WorkStep } from '@/lib/steps'
import { CREATE_FILE, parseCreatedFile, type CreatedFile } from '@/lib/tools'
import type { ToolStep, Variant } from '@/lib/types'
import { useSettings } from '@/stores/settings'

import FileCard from './FileCard.vue'
import Markdown from './Markdown.vue'
import WorkSteps from './WorkSteps.vue'
import WorkTrace from './WorkTrace.vue'

type Block =
  | { kind: 'text'; id: string; text: string }
  | { kind: 'file'; id: string; tool: ToolStep }
  | { kind: 'work'; id: string; steps: WorkStep[] }

const props = defineProps<{ variant: Variant; streaming: boolean }>()
const emit = defineEmits<{ file: [file: CreatedFile] }>()

const isFile = ({ name, args, result }: ToolStep) =>
  name === CREATE_FILE && (result === undefined || !!parseCreatedFile(args))

const steps = computed(() => replySteps(props.variant))
const lastId = computed(() => (props.streaming ? steps.value.at(-1)?.id : undefined))

const blocks = computed(() => {
  const out: Block[] = []
  for (const step of steps.value) {
    if (step.kind === 'text') out.push({ kind: 'text', id: step.id, text: step.text })
    else if (step.kind === 'tool' && isFile(step.tool)) {
      out.push({ kind: 'file', id: step.id, tool: step.tool })
    } else {
      const previous = out.at(-1)
      if (previous?.kind === 'work') previous.steps.push(step)
      else out.push({ kind: 'work', id: `work-${step.id}`, steps: [step] })
    }
  }
  return out
})

const grouped = computed(() => usedTools(props.variant))
const headerId = computed(() =>
  grouped.value ? blocks.value.find((b) => b.kind === 'work')?.id : undefined,
)
const settings = useSettings()
const toggled = ref<boolean>()
const open = computed(
  () => toggled.value ?? (props.streaming || settings.prefs.reasoningView !== 'normal'),
)

const title = computed(() => {
  const { elapsed } = props.variant
  return elapsed === undefined ? 'Worked' : `Worked for ${formatDuration(elapsed)}`
})
</script>

<template>
  <div class="flex w-full min-w-0 flex-col gap-3 empty:hidden">
    <template v-for="block in blocks" :key="block.id">
      <Markdown v-if="block.kind === 'text'" :value="block.text" :streaming="block.id === lastId" />
      <FileCard v-else-if="block.kind === 'file'" :tool="block.tool" @open="emit('file', $event)" />
      <WorkTrace
        v-else-if="block.id === headerId"
        :open="open"
        :icon="BotIcon"
        :title="title"
        :since="streaming ? variant.startedAt : undefined"
        :before="variant.elapsed"
        :usage="variant.usage"
        @update:open="toggled = $event"
      >
        <WorkSteps :steps="block.steps" :streaming="streaming" :last-id="lastId" />
      </WorkTrace>
      <WorkSteps
        v-else-if="!grouped || open"
        :steps="block.steps"
        :streaming="streaming"
        :last-id="lastId"
        :class="grouped && 'border-l pl-4'"
      />
    </template>
  </div>
</template>
