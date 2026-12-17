<script setup lang="ts">
import { computed } from 'vue'

import { PET_HEIGHT, PET_WIDTH, petLayers, type PetMood } from '@/lib/pet'

const props = withDefaults(defineProps<{ mood?: PetMood; masked?: boolean; typing?: boolean }>(), {
  mood: 'idle',
  masked: false,
  typing: false,
})

const layers = computed(() => petLayers(props.mood, props.masked, props.typing))
</script>

<template>
  <svg
    :viewBox="`0 0 ${PET_WIDTH} ${PET_HEIGHT}`"
    shape-rendering="crispEdges"
    fill="currentColor"
    class="pet"
    :data-mood="mood"
    aria-hidden="true"
  >
    <g class="pet-sprite">
      <path v-for="layer in layers" :key="layer.name" :class="`pet-${layer.name}`" :d="layer.d" />
    </g>
  </svg>
</template>

<style scoped>
.pet-sprite {
  animation: pet-hop 1.2s steps(1) infinite;
}
.pet[data-mood='thinking'] .pet-sprite {
  animation: pet-sway 0.9s steps(1) infinite;
}
.pet[data-mood='happy'] .pet-sprite {
  animation: pet-jump 0.5s steps(1) infinite;
}
.pet[data-mood='sleep'] .pet-sprite,
.pet[data-mood='sad'] .pet-sprite {
  animation: none;
}
.pet-eyes-blink {
  animation: pet-blink 4.2s steps(1) infinite;
}
.pet-eyes-shut {
  opacity: 0;
  animation: pet-shut 4.2s steps(1) infinite;
}
.pet-dot-1,
.pet-dot-2,
.pet-dot-3 {
  animation: pet-dot 1.2s steps(1) infinite;
}
.pet-dot-2 {
  animation-delay: 0.3s;
}
.pet-dot-3 {
  animation-delay: 0.6s;
}
.pet-zzz {
  animation: pet-zzz 2.4s steps(3) infinite;
}
.pet-spark {
  animation: pet-dot 0.5s steps(1) infinite;
}

@keyframes pet-hop {
  50% {
    transform: translateY(-1px);
  }
}
@keyframes pet-sway {
  50% {
    transform: translateX(1px);
  }
}
@keyframes pet-jump {
  50% {
    transform: translateY(-2px);
  }
}
@keyframes pet-blink {
  0% {
    opacity: 1;
  }
  95% {
    opacity: 0;
  }
}
@keyframes pet-shut {
  0% {
    opacity: 0;
  }
  95% {
    opacity: 1;
  }
}
@keyframes pet-dot {
  0% {
    opacity: 0;
  }
  50% {
    opacity: 1;
  }
}
@keyframes pet-zzz {
  from {
    opacity: 1;
    transform: translateY(1px);
  }
  to {
    opacity: 0;
    transform: translateY(-2px);
  }
}
</style>
