<script setup lang="ts">
import { SidebarTrigger } from '@/components/ui/sidebar'
</script>

<template>
  <header class="flex h-14 shrink-0 items-center gap-2 px-3">
    <SidebarTrigger class="text-muted-foreground" />
    <slot />
  </header>
</template>
