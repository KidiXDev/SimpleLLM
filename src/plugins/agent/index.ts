import type { Todo } from '@/lib/types'
import { definePlugin } from '@/plugins/sdk'

import { runAgent, SUBMIT_PLAN, UPDATE_TODOS } from './engine'

const STATUSES: readonly Todo['status'][] = ['pending', 'active', 'done']

function parseTodos(value: unknown): Todo[] {
  if (!Array.isArray(value)) throw new Error('todos must be an array')
  return value.map((t: unknown) => {
    const { text, status } = (t ?? {}) as Record<string, unknown>
    if (typeof text !== 'string' || !STATUSES.includes(status as Todo['status'])) {
      throw new Error('Each todo needs text and a status of pending, active or done')
    }
    return { text, status: status as Todo['status'] }
  })
}

export default definePlugin({
  manifest: {
    id: 'simplellm.agent',
    name: 'Agent',
    description: 'Works on tasks in a folder: reads and edits files and runs commands.',
    publisher: 'SimpleLLM',
    version: '1.0.0',
    host: '^1.0.0',
    permissions: ['model', 'workspace:read', 'workspace:write', 'process:exec', 'web'],
    contributes: {
      modes: [{ id: 'agent', label: 'Agent' }],
      settings: [
        { key: 'maxSteps', label: 'Max steps', type: 'number', default: 50, min: 1, max: 200 },
        {
          key: 'commandTimeout',
          label: 'Command timeout (s)',
          type: 'number',
          default: 120,
          min: 5,
          max: 3600,
        },
      ],
    },
  },
  activate(ctx) {
    ctx.modes.register({ id: 'agent', run: runAgent })
    ctx.commands.register({
      id: 'new-chat',
      label: 'New agent chat',
      run: (command) => command.newChat('agent'),
    })
    ctx.tools.register({
      name: UPDATE_TODOS,
      description: 'Replace the todo list shown to the user. Keep exactly one item active.',
      effect: 'none',
      parameters: {
        type: 'object',
        properties: {
          todos: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                text: { type: 'string' },
                status: { type: 'string', enum: [...STATUSES] },
              },
              required: ['text', 'status'],
            },
          },
        },
        required: ['todos'],
      },
      async run(args, tc) {
        tc.todos(parseTodos(args['todos']))
        return 'Todo list updated'
      },
    })
    ctx.tools.register({
      name: SUBMIT_PLAN,
      description: 'Submit your plan for the user to review. Only available in plan mode.',
      effect: 'none',
      parameters: {
        type: 'object',
        properties: { plan: { type: 'string', description: 'The plan in Markdown' } },
        required: ['plan'],
      },
      async run(args, tc) {
        tc.plan(String(args['plan']))
        return 'Plan submitted. Wait for the user to approve it.'
      },
    })
  },
})
