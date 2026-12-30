<script setup lang="ts">
import { FolderOpenIcon, RotateCwIcon, Trash2Icon } from '@lucide/vue'
import type { SettingSpec } from '@plugins/sdk'
import { ref } from 'vue'
import { toast } from 'vue-sonner'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { pickFolder } from '@/lib/files'
import { reportError } from '@/lib/notify'
import { PERMISSION_LABELS, settingValue } from '@/plugins/host/manifest'
import { usePlugins } from '@/stores/plugins'

import PluginAccessDialog from './PluginAccessDialog.vue'

const plugins = usePlugins()
const approving = ref<string | null>(null)

const STATUS_TEXT = {
  incompatible: 'Needs a newer SimpleLLM',
  review: 'Asks for new access',
} as const

async function toggle(id: string, on: boolean) {
  if (on && plugins.missing(id).length) approving.value = id
  else await plugins.setEnabled(id, on)
}

async function loadFolder() {
  const path = await pickFolder()
  if (!path) return
  await plugins.addLocal(path)
  toast('Plugin loaded')
}

async function reload(id: string) {
  await plugins.reloadLocal(id)
  toast(plugins.failures[id] ? 'Reload failed' : 'Plugin reloaded')
}

function saveSetting(id: string, spec: SettingSpec, raw: unknown) {
  const value = spec.type === 'number' ? Math.round(Number(raw)) : raw
  const valid = settingValue(spec, value)
  if (valid === value) plugins.saveSetting(id, spec.key, valid).catch(reportError)
}
</script>

<template>
  <header class="flex min-h-9 items-center justify-between gap-3">
    <h2 class="text-xl font-semibold tracking-tight">Plugins</h2>
    <Button size="sm" variant="outline" @click="loadFolder().catch(reportError)">
      <FolderOpenIcon /> Load folder
    </Button>
  </header>
  <div
    v-for="{ manifest: m } in plugins.plugins"
    :key="m.id"
    class="divide-y rounded-2xl border bg-card"
  >
    <div class="flex items-start justify-between gap-4 px-4 py-3.5">
      <div class="flex min-w-0 flex-col gap-1.5">
        <span class="flex flex-wrap items-center gap-x-2 text-sm font-medium">
          {{ m.name }}
          <span class="text-xs font-normal text-muted-foreground"
            >{{ m.version }} · {{ m.publisher }}</span
          >
          <Badge v-if="plugins.local[m.id]" variant="outline">Local</Badge>
        </span>
        <p v-if="m.description" class="text-sm text-muted-foreground">{{ m.description }}</p>
        <p
          v-if="plugins.local[m.id]"
          class="truncate font-mono text-xs text-muted-foreground"
          :title="plugins.local[m.id]"
        >
          {{ plugins.local[m.id] }}
        </p>
        <div v-if="m.permissions.length" class="flex flex-wrap gap-1">
          <Badge v-for="p in m.permissions" :key="p" variant="secondary">
            {{ PERMISSION_LABELS[p] }}
          </Badge>
        </div>
        <p v-if="plugins.failures[m.id]" class="text-sm text-destructive">
          {{ plugins.failures[m.id] }}
        </p>
        <p
          v-else-if="plugins.status(m.id) in STATUS_TEXT"
          class="flex items-center gap-2 text-sm text-destructive"
        >
          {{ STATUS_TEXT[plugins.status(m.id) as keyof typeof STATUS_TEXT] }}
          <Button
            v-if="plugins.status(m.id) === 'review'"
            size="xs"
            variant="outline"
            @click="approving = m.id"
          >
            Review
          </Button>
        </p>
      </div>
      <Switch
        :model-value="!!plugins.enabled[m.id]"
        :disabled="plugins.status(m.id) === 'incompatible'"
        :aria-label="`Enable ${m.name}`"
        @update:model-value="toggle(m.id, $event).catch(reportError)"
      />
    </div>
    <template v-if="plugins.status(m.id) === 'on'">
      <label
        v-for="s in m.contributes.settings"
        :key="s.key"
        class="flex items-center justify-between gap-4 px-4 py-3.5"
      >
        <span class="text-sm font-medium">{{ s.label }}</span>
        <Switch
          v-if="s.type === 'boolean'"
          :model-value="plugins.setting(m.id, s.key) === true"
          @update:model-value="saveSetting(m.id, s, $event)"
        />
        <Select
          v-else-if="s.type === 'select'"
          :model-value="String(plugins.setting(m.id, s.key))"
          @update:model-value="saveSetting(m.id, s, $event)"
        >
          <SelectTrigger size="sm" class="w-48" :aria-label="s.label"
            ><SelectValue
          /></SelectTrigger>
          <SelectContent>
            <SelectItem v-for="o in s.options" :key="o.value" :value="o.value">
              {{ o.label }}
            </SelectItem>
          </SelectContent>
        </Select>
        <Input
          v-else-if="s.type === 'number'"
          type="number"
          class="w-28"
          :min="s.min"
          :max="s.max"
          :model-value="Number(plugins.setting(m.id, s.key))"
          @change="saveSetting(m.id, s, ($event.target as HTMLInputElement).value)"
        />
        <Input
          v-else
          class="w-48"
          :model-value="String(plugins.setting(m.id, s.key))"
          @change="saveSetting(m.id, s, ($event.target as HTMLInputElement).value)"
        />
      </label>
    </template>
    <div v-if="plugins.local[m.id]" class="flex justify-end gap-1 px-3 py-2">
      <Button size="sm" variant="ghost" @click="reload(m.id).catch(reportError)">
        <RotateCwIcon /> Reload
      </Button>
      <Button
        size="sm"
        variant="ghost"
        @click="plugins.removeLocal(plugins.local[m.id] ?? '').catch(reportError)"
      >
        <Trash2Icon /> Remove
      </Button>
    </div>
  </div>
  <div
    v-for="b in plugins.broken"
    :key="b.path"
    class="flex items-start justify-between gap-4 rounded-2xl border bg-card px-4 py-3.5"
  >
    <div class="flex min-w-0 flex-col gap-1">
      <span class="truncate font-mono text-xs text-muted-foreground" :title="b.path">{{
        b.path
      }}</span>
      <p class="text-sm text-destructive">{{ b.error }}</p>
    </div>
    <Button size="sm" variant="ghost" @click="plugins.removeLocal(b.path).catch(reportError)">
      <Trash2Icon /> Remove
    </Button>
  </div>
  <PluginAccessDialog v-model="approving" />
</template>
