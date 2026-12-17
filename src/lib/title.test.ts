import { describe, expect, it } from 'vite-plus/test'

import { cleanTitle, titlePrompt } from './title'

describe('cleanTitle', () => {
  it.each([
    ['Rust Borrow Checker Basics', 'Rust Borrow Checker Basics'],
    ['"Planning a Tokyo Trip."', 'Planning a Tokyo Trip'],
    ['Title: **Fixing Vue Reactivity**', 'Fixing Vue Reactivity'],
    ["Here's a title:\nSourdough Starter Tips", 'Sourdough Starter Tips'],
    ['<think>user wants a title</think>\nCSS Grid Layouts', 'CSS Grid Layouts'],
    ['Weekend Hiking Plans\n\nThis title captures the main topic.', 'Weekend Hiking Plans'],
    ['<think>still thinking', ''],
  ])('%j -> %j', (raw, expected) => {
    expect(cleanTitle(raw)).toBe(expected)
  })
})

describe('titlePrompt', () => {
  it('ends on a user turn holding the transcript', () => {
    const messages = titlePrompt('hello', 'hi there')
    expect(messages.at(-1)).toMatchObject({ role: 'user' })
    expect(messages.at(-1)?.content).toContain('Assistant: hi there')
  })
})
