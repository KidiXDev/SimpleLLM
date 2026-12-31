<script setup lang="ts">
import { CopyIcon, MinusIcon, SquareIcon, XIcon } from '@lucide/vue'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { cn } from 'cn'
import { onMounted, onUnmounted, ref, watchEffect } from 'vue'

import logo from '@/assets/logo.svg'

const appWindow = getCurrentWindow()
const maximized = ref(false)
let unlisten: (() => void) | undefined

const sync = async () => {
  maximized.value = await appWindow.isMaximized()
}

onMounted(async () => {
  await sync()
  unlisten = await appWindow.onResized(sync)
})
onUnmounted(() => unlisten?.())

watchEffect(() => document.documentElement.toggleAttribute('data-maximized', maximized.value))

const controlClass =
  'flex h-full w-11 items-center justify-center text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground [&_svg]:size-3.5'
</script>

<template>
  <header
    data-tauri-drag-region
    class="pointer-events-auto fixed inset-x-0 top-0 z-20 flex h-(--titlebar-height) items-center bg-sidebar select-none"
  >
    <div
      class="pointer-events-none mr-auto flex items-center gap-2 pl-3.5 text-xs font-medium text-muted-foreground"
    >
      <img :src="logo" alt="" class="size-4" />
      SimpleLLM
    </div>
    <button :class="controlClass" aria-label="Minimize" @click="appWindow.minimize()">
      <MinusIcon />
    </button>
    <button
      :class="controlClass"
      :aria-label="maximized ? 'Restore' : 'Maximize'"
      @click="appWindow.toggleMaximize()"
    >
      <CopyIcon v-if="maximized" class="-scale-x-100" />
      <SquareIcon v-else class="size-3!" />
    </button>
    <button
      :class="cn(controlClass, 'hover:bg-[#c42b1c] hover:text-white')"
      aria-label="Close"
      @click="appWindow.close()"
    >
      <XIcon />
    </button>
  </header>
</template>
