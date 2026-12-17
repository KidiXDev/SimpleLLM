<script setup lang="ts">
import math from '@comark/plugin-katex'
import { Math } from '@comark/plugin-katex/vue'
import { Markdown } from '@comark/vue'
import security from '@comark/vue/plugins/security'
import { caret } from 'comark/effects'

import MarkdownCode from './MarkdownCode.vue'

defineProps<{ value: string; streaming?: boolean }>()

const plugins = [
  math(),
  security({
    blockedTags: ['script', 'iframe', 'embed', 'object', 'form', 'base', 'meta', 'link', 'style'],
  }),
]
const components = { pre: MarkdownCode, math: Math }
const effects = [caret()]
</script>

<template>
  <Suspense>
    <Markdown
      class="typeset"
      :value="value"
      :streaming="streaming"
      :plugins="plugins"
      :components="components"
      :effects="streaming ? effects : []"
    />
  </Suspense>
</template>
