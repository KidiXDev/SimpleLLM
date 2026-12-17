<script setup lang="ts">
import { cn } from 'cn'
import type { HTMLAttributes } from 'vue'

import { Button } from '@/components/ui/button'

import type { ButtonVariants } from '../button'

const props = withDefaults(
  defineProps<{
    class?: HTMLAttributes['class']
    variant?: ButtonVariants['variant']
    size?: ButtonVariants['size']
  }>(),
  {
    variant: 'ghost',
    size: 'icon-xs',
  },
)
</script>

<template>
  <Button
    data-slot="attachment-action"
    :variant="variant"
    :size="size"
    :class="cn('', props.class)"
  >
    <slot />
  </Button>
</template>
