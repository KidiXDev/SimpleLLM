<script setup lang="ts">
import { usePet } from '@/composables/usePet'
import { useSettings } from '@/stores/settings'

import MochiPet from './MochiPet.vue'
import PetScreen from './PetScreen.vue'

defineProps<{ place: 'stage' | 'perch' }>()

const settings = useSettings()
const { mood, masked, typing, keystrokes } = usePet()
</script>

<template>
  <PetScreen v-if="settings.prefs.mascot === 'pixel'" :size="place" />
  <MochiPet
    v-else
    :mood="mood"
    :masked="masked"
    :typing="typing"
    :keystrokes="keystrokes"
    :perched="place === 'perch'"
    :class="place === 'stage' ? 'w-44' : 'w-[4.5rem]'"
  />
</template>
