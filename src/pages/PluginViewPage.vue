<script setup lang="ts">
import { convertFileSrc, invoke, isTauri } from '@tauri-apps/api/core'
import { useEventListener, useMutationObserver } from '@vueuse/core'
import { computed, onBeforeUnmount, ref, useTemplateRef, watch } from 'vue'

import PageHeader from '@/components/PageHeader.vue'
import { reportError } from '@/lib/notify'
import { newId } from '@/lib/types'
import { currentTheme, readMessage, viewDocument } from '@/plugins/host/view'
import { usePlugins } from '@/stores/plugins'

const props = defineProps<{ plugin: string; view: string }>()
const plugins = usePlugins()
const entry = computed(() => plugins.views[`${props.plugin}:${props.view}`])
const frame = useTemplateRef('frame')
const src = ref<string>()
const srcdoc = ref<string>()
let token: string | null = null

function drop() {
  if (token) void invoke('view_set', { id: token, html: null })
  token = null
}

watch(
  () => entry.value?.spec,
  async (spec) => {
    drop()
    src.value = srcdoc.value = undefined
    if (!spec) return
    const doc = viewDocument(spec.html, currentTheme())
    // The browser dev server has no CSP; in the app, inline scripts need the view protocol's own.
    if (!isTauri()) return void (srcdoc.value = doc)
    const id = (token = newId())
    await invoke('view_set', { id, html: doc })
    if (token === id) src.value = convertFileSrc(id, 'pluginview')
  },
  { immediate: true },
)
onBeforeUnmount(drop)

const send = (data: unknown) => frame.value?.contentWindow?.postMessage(data, '*')

useMutationObserver(document.documentElement, () => send({ theme: currentTheme() }), {
  attributeFilter: ['class'],
})

useEventListener(window, 'message', (event: MessageEvent<unknown>) => {
  const spec = entry.value?.spec
  if (!spec?.onMessage || !frame.value || event.source !== frame.value.contentWindow) return
  const message = readMessage(event.data)
  if (message === undefined) return
  Promise.resolve()
    .then(() => spec.onMessage?.(message, { post: (m) => send({ simplellm: m }) }))
    .catch(reportError)
})
</script>

<template>
  <div class="flex h-full min-h-0 flex-col">
    <PageHeader>
      <h1 class="font-semibold">{{ entry?.spec.title ?? 'View' }}</h1>
    </PageHeader>
    <iframe
      v-if="entry"
      ref="frame"
      :key="src ?? srcdoc"
      :title="entry.spec.title"
      :src="src"
      :srcdoc="srcdoc"
      sandbox="allow-scripts"
      class="min-h-0 w-full flex-1 border-0"
    />
    <p v-else class="m-auto text-sm text-muted-foreground">View unavailable</p>
  </div>
</template>
