import { createSharedComposable, useIntervalFn, useTimeoutFn } from '@vueuse/core'
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'

import type { PetMood } from '@/lib/pet'
import { useChats } from '@/stores/chats'
import { useSettings } from '@/stores/settings'

const REACTION_MS = 2600

export const usePet = createSharedComposable(() => {
  const chats = useChats()
  const settings = useSettings()
  const route = useRoute()

  const current = computed(() => {
    const id = route.params['id']
    return typeof id === 'string' ? chats.byId(id) : undefined
  })

  const reaction = ref<'happy' | 'sad'>()
  const { start: clearLater } = useTimeoutFn(() => (reaction.value = undefined), REACTION_MS, {
    immediate: false,
  })
  watch(
    () => chats.lastResult,
    (result) => {
      if (!result) return
      reaction.value = result.ok ? 'happy' : 'sad'
      clearLater()
    },
  )

  const seconds = ref(0)
  const timer = useIntervalFn(() => seconds.value++, 1000, { immediate: false })
  watch(
    () => chats.busy,
    (busy) => {
      seconds.value = 0
      if (busy) timer.resume()
      else timer.pause()
    },
  )

  const mood = computed<PetMood>(() => {
    if (!settings.providers.length) return 'sleep'
    if (chats.busy) return 'thinking'
    return reaction.value ?? 'idle'
  })

  const masked = computed(() => current.value?.private ?? false)

  const model = computed(() => current.value?.model ?? settings.defaultModel)

  const typing = ref(false)
  const { start: stopTypingLater } = useTimeoutFn(() => (typing.value = false), 1200, {
    immediate: false,
  })
  const keystrokes = ref(0)
  function noteTyping() {
    keystrokes.value++
    typing.value = true
    stopTypingLater()
  }

  return { mood, masked, seconds, model, typing, keystrokes, noteTyping }
})
