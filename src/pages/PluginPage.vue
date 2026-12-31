<script setup lang="ts">
import type { SettingSpec } from '@plugins/sdk'
import { computedAsync, useWindowFocus } from '@vueuse/core'
import { computed } from 'vue'

import CodeEditor from '@/components/CodeEditor.vue'
import PageHeader from '@/components/PageHeader.vue'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { reportError } from '@/lib/notify'
import { settingValue } from '@/plugins/host/manifest'
import type { Skill } from '@/plugins/host/skills'
import { usePlugins } from '@/stores/plugins'

const props = defineProps<{ id: string }>()
const plugins = usePlugins()
const plugin = computed(() => plugins.byId(props.id))
const settings = computed(() => plugin.value?.manifest.contributes.settings ?? [])
const focused = useWindowFocus()
const skills = computedAsync<Skill[]>(
  () => {
    const [id] = [props.id, focused.value]
    return plugin.value ? plugins.pluginSkills(id) : []
  },
  [],
  { onError: reportError },
)

const isMultiline = (spec: SettingSpec) => spec.type === 'text' && !!spec.multiline
const codeLanguage = (spec: SettingSpec) => (spec.type === 'text' ? spec.language : undefined)
const isTall = (spec: SettingSpec) => isMultiline(spec) || !!codeLanguage(spec)
const inputValue = (event: Event) => (event.target as HTMLInputElement | HTMLTextAreaElement).value

function save(spec: SettingSpec, raw: unknown) {
  const value = spec.type === 'number' ? Math.round(Number(raw)) : raw
  const valid = settingValue(spec, value)
  if (valid === value) plugins.saveSetting(props.id, spec.key, valid).catch(reportError)
}
</script>

<template>
  <div class="flex h-full min-w-0 flex-col">
    <PageHeader>
      <h1 class="font-semibold">{{ plugin?.manifest.name ?? 'Plugin not found' }}</h1>
    </PageHeader>
    <div class="min-h-0 flex-1 overflow-y-auto">
      <div class="mx-auto flex w-full max-w-3xl flex-col gap-6 px-6 pt-2 pb-10">
        <section v-if="settings.length" class="divide-y rounded-2xl border bg-card">
          <component
            :is="codeLanguage(s) ? 'div' : 'label'"
            v-for="s in settings"
            :key="s.key"
            class="flex justify-between gap-4 px-4 py-3.5"
            :class="isTall(s) ? 'flex-col' : 'items-center'"
          >
            <span class="text-sm font-medium">{{ s.label }}</span>
            <Switch
              v-if="s.type === 'boolean'"
              :model-value="plugins.setting(id, s.key) === true"
              @update:model-value="save(s, $event)"
            />
            <Select
              v-else-if="s.type === 'select'"
              :model-value="String(plugins.setting(id, s.key))"
              @update:model-value="save(s, $event)"
            >
              <SelectTrigger size="sm" class="w-48" :aria-label="s.label">
                <SelectValue />
              </SelectTrigger>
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
              :model-value="Number(plugins.setting(id, s.key))"
              @change="save(s, inputValue($event))"
            />
            <CodeEditor
              v-else-if="s.type === 'text' && s.language"
              :label="s.label"
              :language="s.language"
              :model-value="String(plugins.setting(id, s.key))"
              @update:model-value="save(s, $event)"
            />
            <Textarea
              v-else-if="isMultiline(s)"
              class="min-h-28"
              :model-value="String(plugins.setting(id, s.key))"
              @change="save(s, inputValue($event))"
            />
            <Input
              v-else
              class="w-48"
              :model-value="String(plugins.setting(id, s.key))"
              @change="save(s, inputValue($event))"
            />
          </component>
        </section>
        <section v-if="skills.length" class="flex flex-col gap-2">
          <h2 class="text-sm font-semibold">Skills</h2>
          <div class="divide-y rounded-2xl border bg-card">
            <label
              v-for="skill in skills"
              :key="skill.name"
              class="flex items-center justify-between gap-4 px-4 py-3.5"
            >
              <span class="flex min-w-0 flex-col gap-0.5">
                <span class="text-sm font-medium">/{{ skill.name }}</span>
                <span class="text-sm text-muted-foreground">{{ skill.description }}</span>
              </span>
              <Switch
                :model-value="plugins.skillOn(id, skill.name)"
                @update:model-value="plugins.setSkill(id, skill.name, $event).catch(reportError)"
              />
            </label>
          </div>
        </section>
      </div>
    </div>
  </div>
</template>
