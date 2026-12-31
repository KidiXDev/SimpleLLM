import type { Usage } from './types'

/** A reply can take several requests, and each one sends the whole conversation again. */
export function addUsage(total: Usage | undefined, usage: Usage): Usage {
  if (!total) return usage
  return {
    prompt: total.prompt + usage.prompt,
    completion: total.completion + usage.completion,
    generationMs:
      total.generationMs && usage.generationMs && total.generationMs + usage.generationMs,
  }
}

const MIN_MEASURABLE_MS = 100

export const tokensPerSecond = ({ completion, generationMs = 0 }: Usage) =>
  generationMs < MIN_MEASURABLE_MS ? undefined : completion / (generationMs / 1000)
