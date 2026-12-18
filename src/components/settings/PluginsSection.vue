<script setup lang="ts">
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { reportError } from '@/lib/notify'
import type { NumberSetting, PluginPermission } from '@/plugins/sdk'
import { usePlugins } from '@/stores/plugins'

const plugins = usePlugins()

const PERMISSION_LABELS: Record<PluginPermission, string> = {
  model: 'Models',
  'workspace:read': 'Read files',
  'workspace:write': 'Edit files',
  'process:exec': 'Run commands',
  web: 'Web access',
}

function saveSetting(id: string, spec: NumberSetting, raw: string) {
  const value = Math.round(Number(raw))
  if (Number.isFinite(value) && value >= spec.min && value <= spec.max) {
    plugins.saveSetting(id, spec.key, value).catch(reportError)
  }
}
</script>

<template>
  <header class="flex min-h-9 items-center">
    <h2 class="text-xl font-semibold tracking-tight">Plugins</h2>
  </header>
  <div
    v-for="{ manifest: m } in plugins.plugins"
    :key="m.id"
    class="divide-y rounded-2xl border bg-card"
  >
    <div class="flex items-start justify-between gap-4 px-4 py-3.5">
      <div class="flex min-w-0 flex-col gap-1.5">
        <span class="text-sm font-medium">
          {{ m.name }}
          <span class="ml-1 text-xs font-normal text-muted-foreground"
            >{{ m.version }} · {{ m.publisher }}</span
          >
        </span>
        <p class="text-sm text-muted-foreground">{{ m.description }}</p>
        <div class="flex flex-wrap gap-1">
          <Badge v-for="p in m.permissions" :key="p" variant="secondary">
            {{ PERMISSION_LABELS[p] }}
          </Badge>
        </div>
      </div>
      <Switch
        :model-value="!!plugins.enabled[m.id]"
        :aria-label="`Enable ${m.name}`"
        @update:model-value="plugins.setEnabled(m.id, $event).catch(reportError)"
      />
    </div>
    <template v-if="plugins.enabled[m.id]">
      <label
        v-for="s in m.contributes.settings"
        :key="s.key"
        class="flex items-center justify-between gap-4 px-4 py-3.5"
      >
        <span class="text-sm font-medium">{{ s.label }}</span>
        <Input
          type="number"
          class="w-28"
          :min="s.min"
          :max="s.max"
          :model-value="plugins.setting(m.id, s.key)"
          @change="saveSetting(m.id, s, ($event.target as HTMLInputElement).value)"
        />
      </label>
    </template>
  </div>
</template>
