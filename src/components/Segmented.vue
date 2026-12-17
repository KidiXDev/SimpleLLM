<script setup lang="ts" generic="T extends string">
import type { Component } from 'vue'

defineProps<{ options: readonly { value: T; label: string; icon?: Component }[]; label: string }>()
const model = defineModel<T>({ required: true })
</script>

<template>
  <div class="flex gap-0.5 rounded-lg bg-muted p-0.5" role="radiogroup" :aria-label="label">
    <button
      v-for="o in options"
      :key="o.value"
      type="button"
      role="radio"
      :aria-checked="model === o.value"
      class="flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs text-muted-foreground transition-colors hover:text-foreground aria-checked:bg-card aria-checked:text-foreground aria-checked:shadow-sm [&_svg]:size-3.5"
      @click="model = o.value"
    >
      <component :is="o.icon" v-if="o.icon" /> {{ o.label }}
    </button>
  </div>
</template>
