// Public plugin API. Every call is async and takes serializable data, so plugins can later
// move into an isolated runtime without changing this surface.
import type { Effect, Permission, Todo } from '@/lib/types'

export type PluginPermission =
  | 'model'
  | 'workspace:read'
  | 'workspace:write'
  | 'process:exec'
  | 'web'

export interface NumberSetting {
  key: string
  label: string
  type: 'number'
  default: number
  min: number
  max: number
}

export interface PluginManifest {
  id: string
  name: string
  description: string
  publisher: string
  version: string
  /** Compatible host API range. */
  host: string
  permissions: PluginPermission[]
  contributes: {
    modes?: { id: string; label: string }[]
    settings?: NumberSetting[]
  }
}

export interface JsonSchemaProperty {
  type: 'string' | 'number' | 'integer' | 'boolean' | 'array' | 'object'
  description?: string
  enum?: string[]
  items?: Record<string, unknown>
  properties?: Record<string, unknown>
}

export interface JsonSchema {
  type: 'object'
  properties: Record<string, JsonSchemaProperty>
  required?: string[]
}

export interface ToolContext {
  root: string
  signal: AbortSignal
  output(chunk: string): void
  todos(items: Todo[]): void
  plan(markdown: string): void
}

export interface ToolSpec<C extends ToolContext = ToolContext> {
  name: string
  description: string
  parameters: JsonSchema
  effect: Effect
  run(args: Record<string, unknown>, context: C): Promise<string>
}

export interface ToolCall {
  id: string
  name: string
  args: string
}

export interface ToolOutcome {
  ok: boolean
  result: string
}

export interface ModelTurn {
  toolCalls: ToolCall[]
  finishReason: string | null
}

export interface RunContext {
  readonly signal: AbortSignal
  /** Read live: the user can switch it while the run is going. */
  readonly permission: Permission
  readonly root: string
  setting(key: string): number
  readFile(path: string): Promise<string | null>
  listDir(path: string, depth: number): Promise<string[]>
  model: { turn(request: { system: string; tools: string[] }): Promise<ModelTurn> }
  /** The host validates arguments, applies the permission mode and asks for approval. */
  tools: { list(): { name: string; effect: Effect }[]; call(call: ToolCall): Promise<ToolOutcome> }
  finish(status: 'done' | 'plan_ready'): void
}

export interface ModeSpec {
  id: string
  run(rt: RunContext): Promise<void>
}

export interface CommandContext {
  notify(message: string): void
  /** Opens a new chat in the given mode, such as 'chat' or a mode this plugin registered. */
  newChat(mode: string): Promise<void>
}

export interface CommandSpec {
  id: string
  label: string
  run(context: CommandContext): Promise<void>
}

export interface PluginContext {
  modes: { register(mode: ModeSpec): void }
  tools: { register(tool: ToolSpec): void }
  commands: { register(command: CommandSpec): void }
}

export interface Plugin {
  manifest: PluginManifest
  activate(context: PluginContext): void
}

export const definePlugin = (plugin: Plugin): Plugin => plugin
