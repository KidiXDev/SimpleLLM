<script setup lang="ts" generic="T extends string">
import type { Component } from 'vue'

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'

defineProps<{
  options: readonly { value: T; label: string }[]
  label: string
  icon: Component
}>()
const model = defineModel<T>({ required: true })
</script>

<template>
  <Select v-model="model">
    <SelectTrigger
      size="sm"
      :aria-label="label"
      :title="label"
      class="rounded-full border-transparent bg-transparent font-medium text-muted-foreground shadow-none hover:bg-muted hover:text-foreground dark:bg-transparent dark:hover:bg-muted/50"
    >
      <component :is="icon" />
      <SelectValue />
    </SelectTrigger>
    <SelectContent>
      <SelectItem v-for="o in options" :key="o.value" :value="o.value">{{ o.label }}</SelectItem>
    </SelectContent>
  </Select>
</template>
