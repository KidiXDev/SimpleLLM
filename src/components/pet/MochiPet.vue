<script setup lang="ts">
import { useElementBounding, useMouse, useTimeoutFn } from '@vueuse/core'
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef } from 'vue'

import type { PetMood } from '@/lib/pet'

const props = withDefaults(defineProps<{ mood?: PetMood; masked?: boolean; typing?: boolean }>(), {
  mood: 'idle',
  masked: false,
  typing: false,
})

const LOOK_RANGE = 3.2
const DIZZY_POKES = 5

const svg = useTemplateRef<SVGSVGElement>('svg')
const box = useElementBounding(svg)
const mouse = useMouse({ type: 'client' })

const dizzy = ref(false)
const blinking = ref(false)
const squish = ref(0)
const hearts = ref<{ id: number; x: number }[]>([])
let pokes: number[] = []
let blinkTimer: ReturnType<typeof setTimeout> | undefined

const { start: undizzyLater } = useTimeoutFn(() => (dizzy.value = false), 2400, {
  immediate: false,
})

const face = computed(() => (dizzy.value ? 'dizzy' : props.mood))

const look = computed(() => {
  if (props.typing) return { x: -1.5, y: 3 }
  if (props.mood === 'thinking') return { x: 2, y: -3 }
  if (props.mood === 'sad') return { x: 0, y: 2.5 }
  if (!box.width.value) return { x: 0, y: 0 }
  const cx = box.left.value + box.width.value / 2
  const cy = box.top.value + box.height.value * 0.55
  const dx = mouse.x.value - cx
  const dy = mouse.y.value - cy
  const dist = Math.hypot(dx, dy) || 1
  const reach = Math.min(1, dist / 240)
  return { x: (dx / dist) * LOOK_RANGE * reach, y: (dy / dist) * LOOK_RANGE * reach }
})

function scheduleBlink() {
  blinkTimer = setTimeout(
    () => {
      blinking.value = true
      setTimeout(() => {
        blinking.value = false
        scheduleBlink()
      }, 140)
    },
    2200 + Math.random() * 4200,
  )
}
onMounted(scheduleBlink)
onBeforeUnmount(() => clearTimeout(blinkTimer))

function poke() {
  squish.value++
  const id = Date.now() + Math.random()
  hearts.value.push({ id, x: 40 + Math.random() * 40 })
  setTimeout(() => (hearts.value = hearts.value.filter((h) => h.id !== id)), 900)
  const now = Date.now()
  pokes = [...pokes.filter((t) => now - t < 1600), now]
  if (pokes.length >= DIZZY_POKES) {
    pokes = []
    dizzy.value = true
    undizzyLater()
  }
}
</script>

<template>
  <svg
    ref="svg"
    viewBox="0 0 120 108"
    class="mochi cursor-pointer overflow-visible select-none"
    :data-mood="face"
    :data-typing="typing || undefined"
    aria-hidden="true"
    @click="poke"
  >
    <g class="mochi-hop">
      <g :key="squish" :class="{ 'mochi-squish': squish > 0 }">
        <g class="mochi-breathe">
          <g class="mochi-leaf">
            <path d="M60 24 C 60 18, 61 14, 63 11" class="mochi-line" />
            <path d="M63 12 C 67 3, 80 2, 84 6 C 80 15, 69 17, 63 12 Z" class="mochi-leaf-fill" />
            <path d="M61 15 C 55 7, 45 7, 42 11 C 46 17, 55 18, 61 15 Z" class="mochi-leaf-fill" />
          </g>
          <path
            d="M60 24 C 89 24, 105 46, 105 72 C 105 90, 92 98, 60 98 C 28 98, 15 90, 15 72 C 15 46, 31 24, 60 24 Z"
            class="mochi-body"
          />
          <ellipse cx="60" cy="80" rx="27" ry="13" class="mochi-belly" />
          <ellipse
            cx="38"
            cy="42"
            rx="8"
            ry="4.5"
            transform="rotate(-32 38 42)"
            class="mochi-shine"
          />
          <ellipse cx="35" cy="71" rx="6.5" ry="3.6" class="mochi-cheek" />
          <ellipse cx="85" cy="71" rx="6.5" ry="3.6" class="mochi-cheek" />

          <g v-if="face === 'happy'" class="mochi-line">
            <path d="M40 62 Q46 53 52 62" />
            <path d="M68 62 Q74 53 80 62" />
          </g>
          <g v-else-if="face === 'sleep'" class="mochi-line">
            <path d="M40 59 Q46 65 52 59" />
            <path d="M68 59 Q74 65 80 59" />
          </g>
          <g v-else-if="face === 'dizzy'" class="mochi-line mochi-spin">
            <circle cx="46" cy="59" r="5.5" />
            <circle cx="46" cy="59" r="2" />
            <circle cx="74" cy="59" r="5.5" />
            <circle cx="74" cy="59" r="2" />
          </g>
          <g
            v-else
            class="mochi-eyes"
            :style="{ transform: `translate(${look.x}px, ${look.y}px)` }"
          >
            <g :class="blinking && 'mochi-blink'">
              <ellipse cx="46" cy="59" rx="5.6" ry="7.2" class="mochi-ink" />
              <ellipse cx="74" cy="59" rx="5.6" ry="7.2" class="mochi-ink" />
              <circle cx="48" cy="55.5" r="1.9" class="mochi-glint" />
              <circle cx="76" cy="55.5" r="1.9" class="mochi-glint" />
            </g>
          </g>

          <path v-if="face === 'happy'" d="M53 70 Q60 82 67 70 Z" class="mochi-ink" />
          <ellipse
            v-else-if="face === 'sleep' || face === 'dizzy'"
            cx="60"
            cy="73"
            rx="2.6"
            ry="3.2"
            class="mochi-ink"
          />
          <path v-else-if="face === 'thinking'" d="M56 73 L64 73" class="mochi-line" />
          <path v-else-if="face === 'sad'" d="M54 76 Q60 70 66 76" class="mochi-line" />
          <path v-else d="M54 71 Q60 77 66 71" class="mochi-line" />

          <Transition name="shades">
            <g v-if="masked && face !== 'sleep'" class="mochi-shades">
              <rect x="36" y="51" width="20" height="14" rx="6" />
              <rect x="64" y="51" width="20" height="14" rx="6" />
              <path d="M56 56 L64 56" class="mochi-line" />
              <path d="M40 55 L45 52" class="mochi-shades-glint" />
              <path d="M68 55 L73 52" class="mochi-shades-glint" />
            </g>
          </Transition>
        </g>
      </g>
      <ellipse cx="44" cy="99" rx="9" ry="5.5" class="mochi-body" />
      <ellipse cx="76" cy="99" rx="9" ry="5.5" class="mochi-body" />
    </g>

    <g v-if="face === 'thinking'" class="mochi-ink">
      <circle cx="97" cy="26" r="2.6" class="mochi-dot" />
      <circle cx="105" cy="16" r="3.2" class="mochi-dot" />
      <circle cx="114" cy="6" r="3.8" class="mochi-dot" />
    </g>
    <g v-if="face === 'sleep'" class="mochi-line">
      <path d="M92 30 h7 l-7 8 h7" class="mochi-z" />
      <path d="M103 16 h5 l-5 6 h5" class="mochi-z" />
    </g>
    <path
      v-if="face === 'sad'"
      d="M95 38 C 99 44, 100 47, 97 49 C 94 51, 91 48, 92 45 C 92 43, 94 41, 95 38 Z"
      class="mochi-sweat"
    />
    <g v-if="face === 'happy'" class="mochi-spark">
      <path d="M14 30 l2 5 l5 2 l-5 2 l-2 5 l-2 -5 l-5 -2 l5 -2 Z" />
      <path d="M104 36 l1.5 4 l4 1.5 l-4 1.5 l-1.5 4 l-1.5 -4 l-4 -1.5 l4 -1.5 Z" />
    </g>
    <path
      v-for="h in hearts"
      :key="h.id"
      :d="`M${h.x} 24 c -3 -4 -9 -2 -7 3 c 1 3 7 7 7 7 c 0 0 6 -4 7 -7 c 2 -5 -4 -7 -7 -3 Z`"
      class="mochi-heart"
    />
  </svg>
</template>

<style scoped>
.mochi {
  --mochi-ink: var(--primary-foreground);
}
.mochi-body {
  fill: var(--primary);
  stroke: var(--mochi-ink);
  stroke-width: 2.4;
}
.mochi-belly {
  fill: oklch(1 0 0 / 0.22);
}
.mochi-shine {
  fill: oklch(1 0 0 / 0.55);
}
.mochi-cheek {
  fill: oklch(0.76 0.13 15);
  opacity: 0.5;
  transition: opacity 0.3s;
}
.mochi[data-mood='happy'] .mochi-cheek,
.mochi:active .mochi-cheek {
  opacity: 0.95;
}
.mochi-ink {
  fill: var(--mochi-ink);
}
.mochi-glint {
  fill: oklch(1 0 0);
}
.mochi-line {
  fill: none;
  stroke: var(--mochi-ink);
  stroke-width: 2.4;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.mochi-leaf-fill {
  fill: oklch(0.72 0.15 140);
  stroke: var(--mochi-ink);
  stroke-width: 2;
}
.mochi-leaf {
  transform-origin: 60px 24px;
  animation: mochi-leaf 3.6s ease-in-out infinite;
}
.mochi:hover .mochi-leaf,
.mochi[data-typing] .mochi-leaf {
  animation: mochi-wiggle 0.5s ease-in-out infinite;
}
.mochi-eyes {
  transition: transform 0.18s ease-out;
}
.mochi-eyes ellipse,
.mochi-eyes circle {
  transform-box: fill-box;
  transform-origin: center;
  transition: transform 0.07s;
}
.mochi-blink ellipse,
.mochi-blink circle {
  transform: scaleY(0.1);
}
.mochi-breathe {
  transform-origin: 60px 98px;
  animation: mochi-breathe 3.2s ease-in-out infinite;
}
.mochi[data-mood='thinking'] .mochi-breathe {
  animation: mochi-sway 1.6s ease-in-out infinite;
}
.mochi[data-mood='sad'] .mochi-breathe {
  animation: none;
  transform: scale(1.04, 0.93);
}
.mochi[data-mood='sleep'] .mochi-breathe {
  animation-duration: 5s;
}
.mochi[data-mood='happy'] .mochi-hop {
  animation: mochi-hop 0.7s cubic-bezier(0.3, 0, 0.4, 1) 3;
}
.mochi-squish {
  transform-origin: 60px 98px;
  animation: mochi-squish 0.5s cubic-bezier(0.16, 1, 0.3, 1);
}
.mochi-spin circle {
  transform-box: fill-box;
  transform-origin: center;
  animation: mochi-spin 0.8s linear infinite;
}
.mochi-dot {
  animation: mochi-dot 1.2s ease-in-out infinite;
}
.mochi-dot:nth-child(2) {
  animation-delay: 0.2s;
}
.mochi-dot:nth-child(3) {
  animation-delay: 0.4s;
}
.mochi-z {
  animation: mochi-float 2.6s ease-in-out infinite;
}
.mochi-z + .mochi-z {
  animation-delay: 1.3s;
}
.mochi-sweat {
  fill: oklch(0.85 0.07 230);
  stroke: var(--mochi-ink);
  stroke-width: 1.6;
  animation: mochi-drip 1.8s ease-in infinite;
}
.mochi-spark path {
  fill: oklch(0.88 0.15 95);
  stroke: var(--mochi-ink);
  stroke-width: 1.4;
  transform-box: fill-box;
  transform-origin: center;
  animation: mochi-twinkle 0.7s ease-in-out infinite alternate;
}
.mochi-heart {
  fill: oklch(0.72 0.18 10);
  stroke: var(--mochi-ink);
  stroke-width: 1.4;
  transform-box: fill-box;
  transform-origin: center;
  animation: mochi-heart 0.9s cubic-bezier(0.16, 1, 0.3, 1) forwards;
}
.mochi-shades rect {
  fill: oklch(0.18 0.01 240);
  stroke: var(--mochi-ink);
  stroke-width: 1.6;
}
.mochi-shades-glint {
  stroke: oklch(1 0 0 / 0.7);
  stroke-width: 1.6;
  stroke-linecap: round;
}
.shades-enter-active,
.shades-leave-active {
  transition:
    transform 0.45s cubic-bezier(0.16, 1, 0.3, 1),
    opacity 0.3s;
}
.shades-enter-from,
.shades-leave-to {
  opacity: 0;
  transform: translateY(-14px);
}

@keyframes mochi-breathe {
  50% {
    transform: scale(1.025, 0.97);
  }
}
@keyframes mochi-sway {
  25% {
    transform: rotate(-3deg);
  }
  75% {
    transform: rotate(3deg);
  }
}
@keyframes mochi-hop {
  0%,
  100% {
    transform: translateY(0);
  }
  45% {
    transform: translateY(-12px);
  }
}
@keyframes mochi-squish {
  0% {
    transform: scale(1.18, 0.78);
  }
  40% {
    transform: scale(0.92, 1.1);
  }
  70% {
    transform: scale(1.04, 0.97);
  }
}
@keyframes mochi-leaf {
  50% {
    transform: rotate(6deg);
  }
}
@keyframes mochi-wiggle {
  25% {
    transform: rotate(-12deg);
  }
  75% {
    transform: rotate(12deg);
  }
}
@keyframes mochi-spin {
  to {
    transform: rotate(360deg);
  }
}
@keyframes mochi-dot {
  0%,
  100% {
    opacity: 0.25;
  }
  50% {
    opacity: 1;
  }
}
@keyframes mochi-float {
  0% {
    opacity: 0;
    transform: translate(0, 4px);
  }
  50% {
    opacity: 1;
  }
  100% {
    opacity: 0;
    transform: translate(4px, -8px);
  }
}
@keyframes mochi-drip {
  0% {
    opacity: 0;
    transform: translateY(-4px);
  }
  30% {
    opacity: 1;
  }
  100% {
    opacity: 0;
    transform: translateY(8px);
  }
}
@keyframes mochi-twinkle {
  to {
    transform: scale(0.6) rotate(20deg);
  }
}
@keyframes mochi-heart {
  0% {
    opacity: 1;
    transform: translateY(0) scale(0.6);
  }
  100% {
    opacity: 0;
    transform: translateY(-22px) scale(1.1);
  }
}
</style>
