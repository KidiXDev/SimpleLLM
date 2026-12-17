import type { Component } from 'vue'

import { reportError } from '@/lib/notify'

export interface Action {
  label: string
  icon: Component
  run: () => unknown
  destructive?: boolean
  disabled?: boolean
  separated?: boolean
}

export function runAction(action: Action) {
  Promise.resolve(action.run()).catch(reportError)
}
