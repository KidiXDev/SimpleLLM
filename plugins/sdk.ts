// Public plugin API. Types only and free of app imports, so a plugin outside this repository can
// copy this file for editor support. Everything passed to or from the app must be JSON data.

export type PluginPermission =
  | 'model'
  | 'chats:read'
  | 'chats:write'
  | 'library:read'
  | 'library:write'
  | 'workspace:read'
  | 'workspace:write'
  | 'process:exec'
  | 'web'

export type Effect = 'none' | 'read' | 'write' | 'exec' | 'network'

export type Permission = 'auto' | 'manual' | 'plan'

export interface Todo {
  text: string
  status: 'pending' | 'active' | 'done'
}

export type SettingValue = string | number | boolean

export type SettingSpec = {
  key: string
  label: string
  /** Changing the setting starts the plugin again. */
  restart?: boolean
} & (
  | { type: 'number'; default: number; min: number; max: number }
  | { type: 'text'; default: string; multiline?: boolean; language?: 'json' }
  | { type: 'boolean'; default: boolean }
  | { type: 'select'; default: string; options: { value: string; label: string }[] }
)

export interface ModeInfo {
  id: string
  label: string
  /** The mode works in a folder the user chooses. Without it, file and command tools are not offered. */
  folder: boolean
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
  /** Entry file, relative to the plugin's folder. */
  main: string
  contributes: { modes: ModeInfo[]; settings: SettingSpec[] }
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

export interface ToolOutcome {
  ok: boolean
  result: string
}

/** One of the folders a chat works in. */
export interface WorkspaceFolder {
  /** Unique among the chat's folders. */
  name: string
  /** Absolute path. */
  path: string
}

export interface SkillInfo {
  name: string
  description: string
  /** False when the skill should only be used when the user asks for it. */
  automatic: boolean
}

export interface ToolContext {
  /** The chat's primary folder, or an empty string when its mode has none. */
  root: string
  folders: WorkspaceFolder[]
  signal: AbortSignal
  output(chunk: string): void
  todos(items: Todo[]): Promise<void>
  plan(markdown: string): void
  tools: {
    /** Runs another tool with this plugin's permissions and the chat's permission mode. */
    call(name: string, args: Record<string, unknown>): Promise<ToolOutcome>
  }
}

export interface ToolSpec<C extends ToolContext = ToolContext> {
  name: string
  description: string
  parameters: JsonSchema
  effect: Effect
  run(args: Record<string, unknown>, context: C): string | Promise<string>
}

export interface ToolCall {
  id: string
  name: string
  /** JSON text, as the model wrote it. */
  args: string
}

export interface ModelTurn {
  toolCalls: ToolCall[]
  finishReason: string | null
}

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
}

export interface RunContext {
  readonly signal: AbortSignal
  /** The chat's primary folder, or an empty string when the mode has none. */
  readonly root: string
  /**
   * The chat's folders, the primary one first. With one, paths in `readFile`, `listDir` and tools are relative to it. With
   * several, they start with a folder's name, such as `api/src/main.ts`.
   */
  readonly folders: WorkspaceFolder[]
  /** The user chose no folder, so the chat's only one is in the system's temp folder. */
  readonly temporary: boolean
  /**
   * Absolute path of the chat's folder for throwaway files, or an empty string when the mode has no
   * folders. File tools take paths in it as they are, and write there without asking.
   */
  readonly scratchpad: string
  /** The user can switch it while the run is going. */
  permission(): Promise<Permission>
  /** The chat up to and including the message this run answers. */
  messages(): Promise<ChatMessage[]>
  /** Returns null when the file cannot be read. */
  readFile(path: string): Promise<string | null>
  listDir(path: string, depth: number): Promise<string[]>
  /**
   * Skills in the chat's folders and the user's home folder, and those of plugins. The read_skill
   * tool loads one. The app loads the ones the user names as `/name` before the run starts.
   */
  skills(): Promise<SkillInfo[]>
  /** Adds text to the reply without asking a model. */
  write(text: string): void
  /** Streams one model reply into the chat, with the chat's history and earlier tool results. */
  model: { turn(request: { system: string; tools: string[] }): Promise<ModelTurn> }
  /** The host validates arguments, applies the permission mode and asks for approval. */
  tools: {
    list(): Promise<{ name: string; effect: Effect }[]>
    call(call: ToolCall): Promise<ToolOutcome>
  }
  finish(status: 'done' | 'plan_ready'): void
}

export interface ModeSpec {
  /** A mode declared in the manifest's `contributes.modes`. */
  id: string
  run(run: RunContext): void | Promise<void>
}

export interface ChatSnapshot {
  id: string
  title: string
  mode: string
  messages: ChatMessage[]
}

export interface CommandContext {
  /** The chat a menu command was run on. Needs the chats:read permission. */
  chat: ChatSnapshot | null
  /** The message a message-menu command was run on. Needs the chats:read permission. */
  message: ChatMessage | null
  notify(message: string): void
  copy(text: string): Promise<void>
  /** Opens a new chat in 'chat' or a plugin's mode. */
  newChat(mode: string): Promise<void>
}

export type CommandMenu = 'palette' | 'chat' | 'message' | 'composer'

export interface CommandSpec {
  id: string
  label: string
  /** Where the command appears. Defaults to the command palette. In 'composer' it is `/id`. */
  menus?: CommandMenu[]
  run(context: CommandContext): void | Promise<void>
}

export interface ViewHandle {
  /** Sends a message to the page, where `simplellm.onMessage` receives it. */
  post(message: unknown): void
}

export interface ViewSpec {
  id: string
  title: string
  /**
   * The page, shown in a sandboxed frame without network or app access. Its scripts talk to the
   * plugin with `simplellm.post(message)` and `simplellm.onMessage(handler)`.
   */
  html: string
  onMessage?(message: unknown, view: ViewHandle): void | Promise<void>
}

export interface ChatInfo {
  id: string
  title: string
  mode: string
  /** The primary one of `folders`. */
  folder: string | null
  folders: string[]
  projectId: string | null
  pinned: boolean
  archived: boolean
  createdAt: number
  updatedAt: number
}

export interface LibraryItems {
  prompts: { id: string; command: string; content: string }
  personas: { id: string; name: string; description: string }
  /** Only the user can change `folders`. */
  projects: { id: string; name: string; instructions: string; folders: string[] }
  workspaces: { id: string; name: string; systemPrompt: string }
  /** `card` is a character card in the V3 format; V1 and V2 cards are converted when saved. */
  characters: { id: string; card: unknown }
}

export type LibraryKind = keyof LibraryItems

export interface FileList {
  entries: string[]
  truncated: boolean
}

export interface PluginContext {
  /** Contributions. Register them before `activate` finishes, except tools, which can come later. */
  modes: { register(mode: ModeSpec): void }
  tools: { register(tool: ToolSpec): void }
  commands: { register(command: CommandSpec): void }
  views: { register(view: ViewSpec): void }

  /** Saved chats. Private chats are never included. */
  chats: {
    list(): Promise<ChatInfo[]>
    get(id: string): Promise<ChatSnapshot | null>
    /**
     * Returns the new chat's id. `folder` must be one this plugin can use, see `files`. The user
     * approves changes and commands in it until they switch it to Auto.
     */
    create(options?: {
      mode?: string
      title?: string
      folder?: string
      projectId?: string
      workspaceId?: string
      characterId?: string
    }): Promise<string>
    /**
     * Sends a message as the user and resolves with the reply. A chat in Auto mode runs without
     * approvals, so sending to one also needs the workspace:write and process:exec permissions.
     */
    send(id: string, text: string): Promise<string>
    update(
      id: string,
      patch: {
        title?: string
        systemPrompt?: string
        pinned?: boolean
        archived?: boolean
        webSearch?: boolean
        projectId?: string | null
      },
    ): Promise<void>
    stop(id: string): Promise<void>
    remove(id: string): Promise<void>
  }

  /** The user's providers. Addresses and API keys are never exposed. */
  models: {
    list(): Promise<{ providerId: string; provider: string; models: string[] }[]>
    /** Uses the user's default provider and model unless given. */
    complete(request: {
      messages: { role: 'system' | 'user' | 'assistant'; content: string }[]
      providerId?: string
      model?: string
      temperature?: number
      maxTokens?: number
    }): Promise<string>
  }

  library: {
    list<K extends LibraryKind>(kind: K): Promise<LibraryItems[K][]>
    /** Adds an item, or changes the given fields of the one with `id`. Returns its id. */
    save<K extends LibraryKind>(kind: K, item: Partial<LibraryItems[K]>): Promise<string>
    remove(kind: LibraryKind, id: string): Promise<void>
  }

  /** Files in a chat's folder or one the user picked for this plugin; `path` is relative to `root`. */
  files: {
    /** Returns null when the user cancels. */
    pickFolder(): Promise<string | null>
    read(root: string, path: string): Promise<string>
    write(root: string, path: string, content: string): Promise<void>
    list(root: string, path?: string, depth?: number): Promise<FileList>
    glob(root: string, pattern: string): Promise<FileList>
    grep(
      root: string,
      pattern: string,
      glob?: string,
    ): Promise<{ matches: { path: string; line: number; text: string }[]; truncated: boolean }>
  }

  process: {
    /** Runs a shell command in `root`. `timeout` is in seconds. */
    run(
      root: string,
      command: string,
      options?: { timeout?: number },
    ): Promise<{ output: string; code: number | null; timedOut: boolean }>
    /**
     * Starts a program without a shell, in the user's home folder. It keeps running until it ends,
     * `stop` is called or the plugin turns off. Returns its id.
     */
    start(
      command: string,
      options?: { args?: string[]; env?: Record<string, string> },
    ): Promise<string>
    /** Writes to the program's standard input. */
    write(id: string, text: string): Promise<void>
    /**
     * Resolves with the next line of standard output. After the last one, it rejects with the end of
     * the program's standard error. Read one line at a time.
     */
    read(id: string): Promise<string>
    stop(id: string): Promise<void>
  }

  web: {
    fetch(
      url: string,
      options?: { method?: string; headers?: Record<string, string>; body?: string },
    ): Promise<{ status: number; headers: Record<string, string>; body: string }>
    search(
      query: string,
    ): Promise<{ url: string; title: string; description: string; markdown?: string }[]>
  }

  /** This plugin's own data, kept until the plugin is removed. */
  storage: {
    get(key: string): Promise<unknown>
    set(key: string, value: unknown): Promise<void>
    remove(key: string): Promise<void>
    keys(): Promise<string[]>
  }

  /** This plugin's settings, as declared in `contributes.settings`. */
  settings: { get(key: string): Promise<SettingValue> }

  ui: {
    notify(message: string): Promise<void>
    copy(text: string): Promise<void>
    openChat(id: string): Promise<void>
    /** Opens one of this plugin's views. */
    openView(id: string): Promise<void>
  }
}

/** What a plugin's entry file exports. */
export interface Plugin {
  activate(context: PluginContext): void | Promise<void>
}
