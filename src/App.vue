<script setup lang="ts">
import { onMounted, ref } from 'vue'

import AppSidebar from '@/components/AppSidebar.vue'
import { SidebarInset, SidebarProvider } from '@/components/ui/sidebar'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { openExternal } from '@/lib/links'
import { reportError } from '@/lib/notify'
import { useCharacters } from '@/stores/characters'
import { useChats } from '@/stores/chats'
import { useSettings } from '@/stores/settings'

const ready = ref(false)
const settings = useSettings()
const characters = useCharacters()
const chats = useChats()

onMounted(async () => {
  try {
    await Promise.all([settings.load(), characters.load(), chats.load()])
  } catch (e) {
    reportError(e)
  }
  ready.value = true
})

// The webview would otherwise navigate away from the app on any external link.
function interceptLinks(event: MouseEvent) {
  const link = (event.target as HTMLElement | null)?.closest('a')
  const href = link?.getAttribute('href')
  if (!href || !/^(https?|mailto):/i.test(href)) return
  event.preventDefault()
  openExternal(href)
}
</script>

<template>
  <TooltipProvider :delay-duration="400">
    <SidebarProvider @click.capture="interceptLinks">
      <AppSidebar />
      <SidebarInset class="h-svh min-w-0 overflow-hidden md:h-[calc(100svh-1rem)]">
        <RouterView v-if="ready" />
      </SidebarInset>
    </SidebarProvider>
    <Toaster rich-colors />
  </TooltipProvider>
</template>
