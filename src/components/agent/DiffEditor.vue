<script setup lang="ts">
import { FileDiff, parsePatchFiles, type DiffLineAnnotation } from '@pierre/diffs'
import { useColorMode } from '@vueuse/core'
import { computed, onBeforeUnmount, onMounted, shallowReactive, useTemplateRef, watch } from 'vue'

import type { LineRange, ReviewComment } from '@/plugins/host/review'

const props = defineProps<{ patch: string; maxLines: number; comments: ReviewComment[] }>()
const emit = defineEmits<{ comment: [range: LineRange] }>()
defineSlots<{ comment(props: { comment: ReviewComment }): unknown }>()

const { state: theme } = useColorMode()
const host = useTemplateRef<HTMLElement>('host')
const file = computed(() => parsePatchFiles(props.patch)[0]?.files[0])

/** The library places these elements under their lines, and the comments are teleported into them. */
const places = shallowReactive(new Map<string, HTMLElement>())
const annotations = computed(() =>
  props.comments.map(({ id, side, line }): DiffLineAnnotation<string> => ({
    side,
    lineNumber: line,
    metadata: id,
  })),
)

function placeFor({ metadata: id }: DiffLineAnnotation<string>) {
  const place = places.get(id) ?? document.createElement('div')
  places.set(id, place)
  return place
}

const viewer = new FileDiff<string>({
  theme: { light: 'github-light', dark: 'github-dark' },
  themeType: theme.value === 'dark' ? 'dark' : 'light',
  diffStyle: 'unified',
  hunkSeparators: 'line-info-basic',
  disableFileHeader: true,
  enableGutterUtility: true,
  onGutterUtilityClick: (range) => {
    viewer.setSelectedLines(null)
    emit('comment', range)
  },
  renderAnnotation: placeFor,
  unsafeCSS:
    '[data-utility-button] { background: var(--primary); color: var(--primary-foreground); }',
})

onMounted(() => {
  watch(
    file,
    (fileDiff) => {
      if (!fileDiff || !host.value) return
      viewer.render({
        fileDiff,
        containerWrapper: host.value,
        lineAnnotations: annotations.value,
        renderRange: {
          startingLine: 0,
          totalLines: props.maxLines,
          bufferBefore: 0,
          bufferAfter: 0,
        },
      })
    },
    { immediate: true },
  )
  watch(annotations, (list) => {
    viewer.setLineAnnotations(list)
    viewer.rerender()
  })
  watch(theme, (mode) => viewer.setThemeType(mode === 'dark' ? 'dark' : 'light'))
})
onBeforeUnmount(() => viewer.cleanUp())
</script>

<template>
  <div
    ref="host"
    class="[--diffs-font-family:var(--font-mono)] [--diffs-font-size:12px] [--diffs-header-font-family:var(--font-sans)] [--diffs-line-height:1.6] [&>*]:[--diffs-dark-bg:var(--background)] [&>*]:[--diffs-light-bg:var(--background)]"
  />
  <template v-for="comment in comments" :key="comment.id">
    <Teleport v-if="places.has(comment.id)" :to="places.get(comment.id)">
      <slot name="comment" :comment="comment" />
    </Teleport>
  </template>
</template>
