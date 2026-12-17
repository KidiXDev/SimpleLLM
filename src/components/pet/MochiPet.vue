<script setup lang="ts">
import {
  useElementBounding,
  useIdle,
  useMouse,
  usePreferredReducedMotion,
  useTimeoutFn,
} from '@vueuse/core'
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue'

import type { PetMood } from '@/lib/pet'

const props = withDefaults(
  defineProps<{
    mood?: PetMood
    masked?: boolean
    typing?: boolean
    perched?: boolean
    keystrokes?: number
  }>(),
  { mood: 'idle', masked: false, typing: false, perched: false, keystrokes: 0 },
)

type Fidget = 'look' | 'yawn' | 'twirl' | 'bounce' | 'hum'
type Act = Fidget | 'pat' | 'cheer' | 'fall' | 'startled' | 'flip'
type Face = PetMood | 'dizzy' | 'pat' | 'yawn' | 'hum' | 'surprised'

const LOOK_RANGE = 3.2
const DIZZY_POKES = 5
const PAT_RUB = 70
const DOZE_MS = 45_000
const NOD_OFF_MS = 20_000
const FALL_PEEK_MS = 1900
const FIDGETS: Fidget[] = ['look', 'yawn', 'twirl', 'bounce', 'hum']
const ACT_MS: Record<Act, number> = {
  look: 1800,
  yawn: 1600,
  twirl: 1000,
  bounce: 900,
  hum: 2400,
  pat: 450,
  cheer: 2100,
  fall: 4000,
  startled: 900,
  flip: 800,
}
const SMALL_MOUTH = new Set<Face>(['sleep', 'dizzy', 'hum', 'surprised'])

const svg = useTemplateRef<SVGSVGElement>('svg')
const nod = useTemplateRef<SVGGElement>('nod')
const box = useElementBounding(svg)
const mouse = useMouse({ type: 'client' })
const { idle } = useIdle(DOZE_MS)
const motion = usePreferredReducedMotion()
const reduced = computed(() => motion.value === 'reduce')

const act = ref<Act>()
const dizzy = ref(false)
const blinking = ref(false)
const peeking = ref(false)
const squish = ref(0)
const hearts = ref<{ id: number; x: number }[]>([])
let pokes: number[] = []
let rub = 0
let lastRub = 0
let lastHeart = 0
let noddedOff = false

const timers = new Set<ReturnType<typeof setTimeout>>()
function later(fn: () => void, ms: number) {
  const t = setTimeout(() => {
    timers.delete(t)
    fn()
  }, ms)
  timers.add(t)
  return t
}
onBeforeUnmount(() => timers.forEach(clearTimeout))

let actTimer: ReturnType<typeof setTimeout> | undefined
function play(next: Act, then?: () => void) {
  clearTimeout(actTimer)
  act.value = next
  actTimer = later(() => {
    act.value = undefined
    then?.()
  }, ACT_MS[next])
}

const { start: undizzyLater } = useTimeoutFn(() => (dizzy.value = false), 2400, {
  immediate: false,
})

const dozing = computed(() => idle.value && props.mood === 'idle' && !act.value)

const face = computed<Face>(() => {
  if (act.value === 'fall') return peeking.value ? 'idle' : 'surprised'
  if (dizzy.value) return 'dizzy'
  if (act.value === 'startled') return 'surprised'
  if (act.value === 'pat') return 'pat'
  if (act.value === 'cheer') return 'happy'
  if (act.value === 'yawn' || act.value === 'hum') return act.value
  if (dozing.value) return 'sleep'
  return props.mood
})

const eyes = computed(() => {
  switch (face.value) {
    case 'happy':
      return 'up'
    case 'sleep':
    case 'yawn':
    case 'pat':
      return 'down'
    case 'dizzy':
      return 'dizzy'
    default:
      return 'open'
  }
})

const glancing = computed(() => act.value === 'look' || (act.value === 'fall' && peeking.value))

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
  later(
    () => {
      blinking.value = true
      later(() => {
        blinking.value = false
        scheduleBlink()
      }, 140)
    },
    2200 + Math.random() * 4200,
  )
}

function scheduleFidget() {
  later(
    () => {
      const calm = props.mood === 'idle' && !props.typing && !act.value && !dizzy.value
      if (calm && !idle.value && !reduced.value) {
        play(FIDGETS[Math.floor(Math.random() * FIDGETS.length)] ?? 'look')
      }
      scheduleFidget()
    },
    7000 + Math.random() * 7000,
  )
}

onMounted(() => {
  scheduleBlink()
  scheduleFidget()
})

function addHeart() {
  const id = Date.now() + Math.random()
  hearts.value.push({ id, x: 40 + Math.random() * 40 })
  later(() => (hearts.value = hearts.value.filter((h) => h.id !== id)), 900)
}

function fall() {
  if (!props.perched || reduced.value || act.value === 'fall') return
  peeking.value = false
  play('fall', () => (peeking.value = false))
  later(() => (peeking.value = true), FALL_PEEK_MS)
}

function poke() {
  if (act.value === 'fall') return
  squish.value++
  addHeart()
  const now = Date.now()
  pokes = [...pokes.filter((t) => now - t < 1600), now]
  if (pokes.length < DIZZY_POKES) return
  pokes = []
  dizzy.value = true
  undizzyLater()
  later(fall, 1300)
}

function flip() {
  if (act.value !== 'fall' && !reduced.value) play('flip')
}

function rubHead(event: PointerEvent) {
  if (act.value === 'fall' || !box.height.value) return
  if ((event.clientY - box.top.value) / box.height.value > 0.55) return
  const now = performance.now()
  if (now - lastRub > 350) rub = 0
  lastRub = now
  rub += Math.abs(event.movementX) + Math.abs(event.movementY) * 0.5
  if (rub < PAT_RUB && act.value !== 'pat') return
  if (now - lastHeart > 600) {
    lastHeart = now
    addHeart()
  }
  play('pat', () => play('cheer'))
}

watch(
  () => props.mood,
  (mood) => {
    if (mood === 'sad') later(fall, 500)
  },
)

watch(idle, (now, was) => {
  if (now || !was) return
  noddedOff = false
  if (props.mood === 'idle' && !act.value) play('startled')
})

watch(dozing, (asleep) => {
  if (!asleep || noddedOff || !props.perched) return
  later(() => {
    if (!dozing.value) return
    noddedOff = true
    fall()
  }, NOD_OFF_MS)
})

watch(
  () => props.keystrokes,
  () => {
    if (reduced.value || act.value) return
    nod.value?.animate(
      [
        { transform: 'none' },
        { transform: 'translateY(1.6px) scale(1.015, 0.975)' },
        { transform: 'none' },
      ],
      { duration: 170, easing: 'ease-out' },
    )
  },
)
</script>

<template>
  <svg
    ref="svg"
    viewBox="0 0 120 108"
    class="mochi cursor-pointer overflow-visible select-none"
    :data-mood="face"
    :data-act="act"
    :data-typing="typing || undefined"
    aria-hidden="true"
    @click="poke"
    @dblclick="flip"
    @pointermove="rubHead"
  >
    <g class="mochi-fall">
      <g class="mochi-hop">
        <g :key="squish" :class="{ 'mochi-squish': squish > 0 }">
          <g ref="nod" class="mochi-nod">
            <g class="mochi-breathe">
              <g class="mochi-leaf">
                <path d="M60 24 C 60 18, 61 14, 63 11" class="mochi-line mochi-mark" />
                <path
                  d="M63 12 C 67 3, 80 2, 84 6 C 80 15, 69 17, 63 12 Z"
                  class="mochi-leaf-fill"
                />
                <path
                  d="M61 15 C 55 7, 45 7, 42 11 C 46 17, 55 18, 61 15 Z"
                  class="mochi-leaf-fill"
                />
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

              <g v-if="eyes === 'up'" class="mochi-line">
                <path d="M40 62 Q46 53 52 62" />
                <path d="M68 62 Q74 53 80 62" />
              </g>
              <g v-else-if="eyes === 'down'" class="mochi-line">
                <path d="M40 59 Q46 65 52 59" />
                <path d="M68 59 Q74 65 80 59" />
              </g>
              <g v-else-if="eyes === 'dizzy'" class="mochi-line mochi-spin">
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
                <g :class="{ 'mochi-blink': blinking, 'mochi-glance': glancing }">
                  <template v-for="x in [46, 74]" :key="x">
                    <ellipse
                      :cx="x"
                      cy="59"
                      :rx="face === 'surprised' ? 6.4 : 5.6"
                      :ry="face === 'surprised' ? 8.4 : 7.2"
                      class="mochi-ink"
                    />
                    <circle :cx="x + 2" cy="55.5" r="1.9" class="mochi-glint" />
                  </template>
                </g>
              </g>

              <path v-if="face === 'happy'" d="M53 70 Q60 82 67 70 Z" class="mochi-ink" />
              <ellipse
                v-else-if="face === 'yawn'"
                cx="60"
                cy="75"
                rx="4.6"
                ry="6.4"
                class="mochi-ink mochi-yawn"
              />
              <path
                v-else-if="face === 'pat'"
                d="M52 71 q4 4.5 8 0 q4 4.5 8 0"
                class="mochi-line"
              />
              <ellipse
                v-else-if="SMALL_MOUTH.has(face)"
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
        </g>
        <ellipse cx="44" cy="99" rx="9" ry="5.5" class="mochi-body" />
        <ellipse cx="76" cy="99" rx="9" ry="5.5" class="mochi-body" />
      </g>
    </g>

    <g v-if="face === 'thinking'" class="mochi-mark-fill">
      <circle cx="97" cy="26" r="2.6" class="mochi-dot" />
      <circle cx="105" cy="16" r="3.2" class="mochi-dot" />
      <circle cx="114" cy="6" r="3.8" class="mochi-dot" />
    </g>
    <g v-if="face === 'sleep'" class="mochi-line mochi-mark">
      <path d="M92 30 h7 l-7 8 h7" class="mochi-z" />
      <path d="M103 16 h5 l-5 6 h5" class="mochi-z" />
    </g>
    <g v-if="face === 'hum'" class="mochi-notes">
      <g class="mochi-note">
        <ellipse cx="94" cy="32" rx="3.2" ry="2.5" />
        <path d="M97 32 V20 q4 1 6 5" />
      </g>
      <g class="mochi-note">
        <ellipse cx="104" cy="20" rx="3.2" ry="2.5" />
        <path d="M107 20 V8 q4 1 6 5" />
      </g>
    </g>
    <g v-if="face === 'surprised' && act !== 'fall'" class="mochi-alert">
      <path d="M99 6 L97.6 18" class="mochi-line mochi-mark" />
      <circle cx="97" cy="24" r="1.8" class="mochi-mark-fill" />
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
.mochi[data-mood='pat'] .mochi-cheek,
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
.mochi-mark {
  stroke: var(--mochi-mark);
}
.mochi-mark-fill {
  fill: var(--mochi-mark);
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

.mochi-nod {
  transform-origin: 60px 98px;
}
.mochi-fall,
.mochi-hop {
  transform-origin: 60px 100px;
}
.mochi[data-act='pat'] .mochi-breathe {
  animation: mochi-pat 0.42s ease-in-out infinite;
}
.mochi[data-act='pat'] .mochi-leaf {
  animation: none;
  transform: rotate(-18deg) scaleY(0.75);
  transition: transform 0.2s;
}
.mochi[data-act='yawn'] .mochi-breathe {
  animation: mochi-stretch 1.6s ease-in-out;
}
.mochi-yawn {
  transform-box: fill-box;
  transform-origin: center;
  animation: mochi-yawn 1.6s ease-in-out;
}
.mochi[data-act='twirl'] .mochi-leaf {
  animation: mochi-twirl 1s cubic-bezier(0.3, 1.4, 0.5, 1);
}
.mochi[data-act='bounce'] .mochi-hop {
  animation: mochi-bounce 0.9s cubic-bezier(0.3, 0, 0.4, 1);
}
.mochi[data-act='hum'] .mochi-breathe {
  animation: mochi-sway 1.2s ease-in-out 2;
}
.mochi[data-act='startled'] .mochi-hop {
  animation: mochi-startle 0.6s cubic-bezier(0.16, 1, 0.3, 1);
}
.mochi[data-act='flip'] .mochi-hop {
  transform-origin: 60px 64px;
  animation: mochi-flip 0.8s cubic-bezier(0.4, 0, 0.3, 1);
}
.mochi[data-act='fall'] {
  clip-path: inset(-80% -80% 9% -80%);
}
.mochi[data-act='fall'] .mochi-fall {
  animation: mochi-fall 4s linear forwards;
}
.mochi-glance {
  animation: mochi-glance 1.8s ease-in-out;
}
.mochi-note {
  fill: none;
  stroke: var(--mochi-mark);
  stroke-width: 1.8;
  stroke-linecap: round;
  animation: mochi-float 1.2s ease-out infinite;
}
.mochi-note ellipse {
  fill: var(--mochi-mark);
}
.mochi-note + .mochi-note {
  animation-delay: 0.6s;
}
.mochi-alert {
  transform-box: fill-box;
  transform-origin: bottom;
  animation: mochi-alert 0.5s cubic-bezier(0.34, 1.56, 0.64, 1);
}

@keyframes mochi-pat {
  50% {
    transform: scale(1.06, 0.92);
  }
}
@keyframes mochi-stretch {
  40%,
  70% {
    transform: scale(0.95, 1.07);
  }
}
@keyframes mochi-yawn {
  0% {
    transform: scaleY(0.3);
  }
  40%,
  70% {
    transform: scaleY(1.1);
  }
  100% {
    transform: scaleY(0.3);
  }
}
@keyframes mochi-twirl {
  to {
    transform: rotate(360deg);
  }
}
@keyframes mochi-bounce {
  30% {
    transform: translateY(-9px);
  }
  55% {
    transform: translateY(0) scale(1.05, 0.95);
  }
  75% {
    transform: translateY(-4px);
  }
}
@keyframes mochi-startle {
  30% {
    transform: translateY(-14px) scale(0.94, 1.08);
  }
  70% {
    transform: translateY(0) scale(1.06, 0.94);
  }
}
@keyframes mochi-flip {
  20% {
    transform: translateY(2px) scale(1.08, 0.88);
  }
  55% {
    transform: translateY(-30px) rotate(180deg);
  }
  85% {
    transform: translateY(0) rotate(360deg) scale(1.08, 0.9);
  }
  100% {
    transform: rotate(360deg);
  }
}
@keyframes mochi-glance {
  20%,
  40% {
    transform: translateX(-3.5px);
  }
  60%,
  80% {
    transform: translateX(3.5px);
  }
}
@keyframes mochi-alert {
  from {
    opacity: 0;
    transform: scale(0.4);
  }
}
@keyframes mochi-fall {
  6% {
    transform: rotate(-10deg);
  }
  12% {
    transform: rotate(9deg);
  }
  18% {
    transform: translate(4px, 0) rotate(16deg);
    animation-timing-function: cubic-bezier(0.5, 0, 0.9, 0.4);
  }
  30% {
    transform: translate(14px, 122px) rotate(50deg);
  }
  48% {
    transform: translate(0, 122px);
    animation-timing-function: cubic-bezier(0.16, 1, 0.3, 1);
  }
  60%,
  80% {
    transform: translate(0, 30px);
    animation-timing-function: cubic-bezier(0.3, 0, 0.4, 1);
  }
  90% {
    transform: translate(0, -12px) scale(0.95, 1.08);
  }
  95% {
    transform: scale(1.08, 0.92);
  }
  100% {
    transform: none;
  }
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
