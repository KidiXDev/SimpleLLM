<script setup lang="ts">
import { XIcon } from '@lucide/vue'
import { useElementSize } from '@vueuse/core'
import { computed, ref, useTemplateRef } from 'vue'

import { Button } from '@/components/ui/button'
import { reportError } from '@/lib/notify'
import { useSettings } from '@/stores/settings'

const KEY_STEP = 32

defineProps<{ title: string }>()
const emit = defineEmits<{ close: [] }>()

const settings = useSettings()
const panel = useTemplateRef('panel')
const { width: shownWidth } = useElementSize(panel, undefined, { box: 'border-box' })
const dragged = ref<number>()

const width = computed(() => {
  const chosen = dragged.value ?? settings.prefs.sidePanelWidth
  return chosen === null ? 'clamp(24rem, 50%, 60rem)' : `clamp(24rem, ${chosen}px, 100% - 24rem)`
})

const save = (sidePanelWidth: number | null) =>
  settings.savePrefs({ sidePanelWidth }).catch(reportError)

const handleOf = (event: PointerEvent) => event.currentTarget as HTMLElement

function drag(event: PointerEvent) {
  if (!panel.value || !handleOf(event).hasPointerCapture(event.pointerId)) return
  dragged.value = Math.round(panel.value.getBoundingClientRect().right - event.clientX)
}

async function endDrag() {
  if (dragged.value === undefined || !panel.value) return
  await save(panel.value.offsetWidth)
  dragged.value = undefined
}
</script>

<template>
  <aside
    ref="panel"
    class="absolute inset-0 z-20 flex flex-col border-l bg-background lg:relative lg:inset-auto lg:w-(--panel-width) lg:shrink-0"
    :style="{ '--panel-width': width }"
    :aria-label="title"
    @keydown.esc="emit('close')"
  >
    <div
      role="separator"
      tabindex="0"
      aria-orientation="vertical"
      aria-label="Resize panel"
      :aria-valuenow="Math.round(shownWidth)"
      :aria-valuetext="`${Math.round(shownWidth)} px`"
      class="absolute inset-y-0 -left-1 z-10 hidden w-2 cursor-col-resize touch-none outline-none after:absolute after:inset-y-0 after:left-1/2 after:w-0.5 after:-translate-x-1/2 after:transition-colors hover:after:bg-primary focus-visible:after:bg-primary lg:block"
      :class="dragged !== undefined && 'after:bg-primary'"
      @pointerdown.left="handleOf($event).setPointerCapture($event.pointerId)"
      @mousedown.prevent
      @pointermove="drag"
      @lostpointercapture="endDrag"
      @dblclick="save(null)"
      @keydown.left.prevent="save(shownWidth + KEY_STEP)"
      @keydown.right.prevent="save(shownWidth - KEY_STEP)"
    />
    <div class="flex h-12 shrink-0 items-center gap-2 pr-3 pl-4">
      <h2 class="truncate text-sm font-medium">{{ title }}</h2>
      <slot name="summary" />
      <div class="ml-auto flex shrink-0 items-center gap-1">
        <slot name="actions" />
        <Button size="icon-sm" variant="ghost" aria-label="Close" @click="emit('close')">
          <XIcon />
        </Button>
      </div>
    </div>
    <slot />
  </aside>
</template>
