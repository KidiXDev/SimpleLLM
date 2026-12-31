/// <reference types="node" />
import vm from 'node:vm'

import type { Spawn } from './worker'

const ignore = () => {}

export const vmSpawn: Spawn = (source) => {
  let onMessage: (data: unknown) => void = ignore
  const context = vm.createContext({
    AbortController,
    queueMicrotask,
    setTimeout,
    clearTimeout,
    console,
    navigator,
  })
  context['postMessage'] = (m: unknown) => {
    const data = structuredClone(m)
    queueMicrotask(() => onMessage(data))
  }
  // Like WorkerGlobalScope: some network APIs are own properties, others are on the prototype.
  vm.runInContext(
    `globalThis.self = globalThis
     globalThis.fetch = () => 'leak'
     const scope = Object.create(Object.getPrototypeOf(globalThis))
     scope.XMLHttpRequest = class {}
     scope.importScripts = () => {}
     Object.setPrototypeOf(globalThis, scope)`,
    context,
  )
  vm.runInContext(source, context)
  return {
    send: (m) => {
      const data = structuredClone(m)
      queueMicrotask(() => {
        const handler = context['onmessage'] as ((e: { data: unknown }) => void) | undefined
        handler?.({ data })
      })
    },
    terminate: () => (onMessage = ignore),
    listen: (handler) => (onMessage = handler),
  }
}
