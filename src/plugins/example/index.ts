import { definePlugin } from '@/plugins/sdk'

/** Reference plugin: uses only the public SDK and needs no permissions. */
export function localTime(date = new Date()): string {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const offset = -date.getTimezoneOffset()
  const sign = offset >= 0 ? '+' : '-'
  const hh = String(Math.floor(Math.abs(offset) / 60)).padStart(2, '0')
  const mm = String(Math.abs(offset) % 60).padStart(2, '0')
  return `${date.toLocaleString('sv-SE')} ${zone} (UTC${sign}${hh}:${mm})`
}

export default definePlugin({
  manifest: {
    id: 'simplellm.example',
    name: 'Clock',
    description: 'Example plugin. Adds a current time tool for agents and a command.',
    publisher: 'SimpleLLM',
    version: '1.0.0',
    host: '^1.0.0',
    permissions: [],
    contributes: {},
  },
  activate(ctx) {
    ctx.tools.register({
      name: 'current_time',
      description: 'Get the current local date, time and time zone.',
      effect: 'none',
      parameters: { type: 'object', properties: {} },
      run: async () => localTime(),
    })
    ctx.commands.register({
      id: 'show-time',
      label: 'Show current time',
      run: async (command) => command.notify(localTime()),
    })
  },
})
