<script setup lang="ts">
import { useEventListener } from '@vueuse/core'
import { onMounted, ref, useTemplateRef } from 'vue'
import { useRouter } from 'vue-router'

import AppSidebar from '@/components/AppSidebar.vue'
import CommandPalette from '@/components/CommandPalette.vue'
import TitleBar from '@/components/TitleBar.vue'
import { SidebarInset, SidebarProvider } from '@/components/ui/sidebar'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { hasFiles } from '@/lib/files'
import { openExternal } from '@/lib/links'
import { reportError } from '@/lib/notify'
import { checkForUpdate } from '@/lib/updater'
import { useCharacters } from '@/stores/characters'
import { useChats } from '@/stores/chats'
import { usePlugins } from '@/stores/plugins'
import { useProjects } from '@/stores/projects'
import { useSettings } from '@/stores/settings'

const ready = ref(false)
const settings = useSettings()
const characters = useCharacters()
const chats = useChats()
const projects = useProjects()
const plugins = usePlugins()
const router = useRouter()
plugins.setNavigator((path) => router.push(path))

onMounted(async () => {
  try {
    await Promise.all([
      settings.load(),
      characters.load(),
      chats.load(),
      projects.load(),
      plugins.load(),
    ])
  } catch (e) {
    reportError(e)
  }
  ready.value = true
  if (import.meta.env.PROD) checkForUpdate().catch((e: unknown) => console.warn(e))
})

// The webview would otherwise navigate away from the app on any external link.
function interceptLinks(event: MouseEvent) {
  const link = (event.target as HTMLElement | null)?.closest('a')
  const href = link?.getAttribute('href')
  if (!href || !/^(https?|mailto):/i.test(href)) return
  event.preventDefault()
  openExternal(href)
}

// The webview would otherwise open a dropped file in place of the app.
useEventListener(document, ['dragover', 'drop'], (event: DragEvent) => {
  if (hasFiles(event)) event.preventDefault()
})

const modals = useTemplateRef('modals')

// reka-ui closes a modal on any pointerdown outside it that reaches the document.
function keepModalOpen(event: PointerEvent) {
  if (modals.value?.childElementCount) event.stopPropagation()
}

function suppressNativeMenu(event: MouseEvent) {
  const target = event.target as HTMLElement | null
  if (target?.closest('input, textarea, [contenteditable]')) return
  if (window.getSelection()?.toString()) return
  event.preventDefault()
}
</script>

<template>
  <TooltipProvider :delay-duration="400">
    <TitleBar @pointerdown="keepModalOpen" />
    <SidebarProvider
      class="h-svh min-h-0 pt-(--titlebar-height)"
      @click.capture="interceptLinks"
      @contextmenu="suppressNativeMenu"
    >
      <AppSidebar />
      <SidebarInset
        class="h-[calc(100svh-var(--titlebar-height))] min-w-0 overflow-hidden md:h-[calc(100svh-var(--titlebar-height)-1rem)]"
      >
        <RouterView v-if="ready" />
      </SidebarInset>
    </SidebarProvider>
    <CommandPalette v-if="ready" />
    <Toaster rich-colors />
    <div
      id="modals"
      ref="modals"
      class="pointer-events-none fixed inset-x-0 top-(--titlebar-height) bottom-0 z-50 transform-gpu overflow-hidden"
    />
  </TooltipProvider>
</template>
