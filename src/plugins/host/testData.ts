/** Plugin files kept in memory, in place of the native commands. */
export const pluginFiles = new Map<string, string>()

interface Args {
  path?: string
  content?: string
}

/** The result of a plugin file command, or undefined for any other command. */
export function pluginData(cmd: string, { path = '', content = '' }: Args = {}): unknown {
  switch (cmd) {
    case 'plugin_data_read':
      return pluginFiles.get(path) ?? null
    case 'plugin_data_write':
      pluginFiles.set(path, content)
      return null
    case 'plugin_data_delete':
      pluginFiles.delete(path)
      return null
    case 'session_list':
      return [...pluginFiles.keys()].filter((p) => p.endsWith('.jsonl'))
    case 'plugin_skills':
    case 'session_search':
      return []
    default:
      return undefined
  }
}
