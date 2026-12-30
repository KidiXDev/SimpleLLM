/// <reference types="node" />
import vm from 'node:vm'

import type { Spawn } from './worker'

const ignore = () => {}

/** Runs the worker source in a separate V8 context whose global stands in for a worker's `self`. */
export const vmSpawn: Spawn = (source) => {
  let onMessage: (data: unknown) => void = ignore
  const context = vm.createContext({ AbortController, queueMicrotask, console, navigator })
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
