<script setup lang="ts">
import { useIntersectionObserver } from '@vueuse/core'
import { ref } from 'vue'

import { useCharacterAvatar } from '@/composables/useCharacterAvatar'

const props = defineProps<{ id: string; name: string }>()
const portrait = ref<HTMLElement | null>(null)
const visible = ref(false)

useIntersectionObserver(portrait, ([entry]) => {
  visible.value = entry?.isIntersecting ?? false
})

const avatar = useCharacterAvatar(() => (visible.value ? props.id : undefined))
</script>

<template>
  <div ref="portrait" class="size-full">
    <img
      v-if="avatar"
      :src="avatar"
      :alt="name"
      class="size-full object-cover transition-transform duration-500 ease-out-expo group-hover:scale-[1.03]"
    />
    <span
      v-else
      class="lcd-dots grid size-full place-items-center font-pixel text-[48px] leading-none text-lcd-ink"
    >
      {{ name.slice(0, 1) }}
    </span>
  </div>
</template>
