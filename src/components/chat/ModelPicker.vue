<script setup lang="ts">
import { CheckIcon, ChevronsUpDownIcon } from '@lucide/vue'
import { ref } from 'vue'

import { Button } from '@/components/ui/button'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { providerModelIds } from '@/lib/types'
import { useSettings } from '@/stores/settings'

defineProps<{ providerId: string | null; model: string | null }>()
const emit = defineEmits<{ change: [providerId: string, model: string] }>()

const settings = useSettings()
const open = ref(false)

function pick(providerId: string, model: string) {
  emit('change', providerId, model)
  open.value = false
}
</script>

<template>
  <Popover v-model:open="open">
    <PopoverTrigger as-child>
      <Button
        variant="ghost"
        size="sm"
        class="max-w-72 min-w-0 shrink justify-between gap-1.5 rounded-full px-3 font-semibold"
      >
        <span class="truncate">{{ model ?? 'Select model' }}</span>
        <ChevronsUpDownIcon class="opacity-50" />
      </Button>
    </PopoverTrigger>
    <PopoverContent class="w-80 p-0" align="start">
      <Command>
        <CommandInput placeholder="Search models" />
        <CommandList>
          <CommandEmpty>No models</CommandEmpty>
          <CommandGroup
            v-for="provider in settings.providers"
            :key="provider.id"
            :heading="provider.name"
          >
            <CommandItem
              v-for="m in providerModelIds(provider)"
              :key="m"
              :value="`${provider.name} ${m}`"
              @select="pick(provider.id, m)"
            >
              <span class="truncate">{{ m }}</span>
              <CheckIcon v-if="providerId === provider.id && model === m" class="ml-auto" />
            </CommandItem>
          </CommandGroup>
        </CommandList>
      </Command>
    </PopoverContent>
  </Popover>
</template>
