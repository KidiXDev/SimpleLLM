import type { Usage } from './types'

/** A reply can take several requests, and each one sends the whole conversation again. */
export const addUsage = (total: Usage | undefined, usage: Usage): Usage => ({
  prompt: (total?.prompt ?? 0) + usage.prompt,
  completion: (total?.completion ?? 0) + usage.completion,
})
