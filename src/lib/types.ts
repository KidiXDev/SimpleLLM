import type { ChatMessage, Effect, Permission, Todo } from '@plugins/sdk'

export type { Effect, Permission }

export interface Provider {
  id: string
  name: string
  baseUrl: string
  headers: Record<string, string>
  models: string[]
  /** Tokens by model, for the models whose limit the provider reports. */
  contextLimits: Record<string, number>
  modelId: string | null
  /** For its chats that have no value of their own. */
  defaults: ChatOptions
}

export function providerModelIds(provider: Provider): string[] {
  const { modelId, models } = provider
  return modelId ? [modelId, ...models.filter((model) => model !== modelId)] : models
}

export const EFFORTS = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const

/** Sent with every request as they are; what is left out is up to the provider. */
export interface Params {
  temperature?: number
  top_p?: number
  max_tokens?: number
  frequency_penalty?: number
  presence_penalty?: number
  reasoning_effort?: (typeof EFFORTS)[number]
}

/** What a chat and its provider can each set. An empty prompt, a missing parameter and null are unset. */
export interface ChatOptions {
  systemPrompt: string
  params: Params
  contextTokens: number | null
  /** Tokens from which an agent chat is summarized. */
  compactTokens: number | null
  webSearch: boolean | null
  vision: boolean | null
}

export type ResolvedOptions = { [K in keyof ChatOptions]: NonNullable<ChatOptions[K]> }

export const unsetOptions = (): ChatOptions => ({
  systemPrompt: '',
  params: {},
  contextTokens: null,
  compactTokens: null,
  webSearch: null,
  vision: null,
})

export interface ToolStep {
  id: string
  name: string
  args: string
  round: number
  result?: string
}

export interface Usage {
  prompt: number
  completion: number
}

export interface AgentConfig {
  /** The plugin mode that answers in this chat. */
  mode: string
  /** The chat's own folder, used unless its project has folders. */
  root: string
  permission: Permission
}

export type RunItem =
  | { id: string; turn: number; type: 'text' | 'reasoning'; text: string }
  | {
      id: string
      turn: number
      type: 'tool'
      name: string
      args: string
      effect: Effect
      status: 'awaiting' | 'running' | 'done' | 'denied' | 'error'
      result?: string
      /** Set while waiting: why approval is needed and whether "Always allow" applies. */
      approval?: { reasons: string[]; always: boolean }
    }

export type ToolItem = Extract<RunItem, { type: 'tool' }>

/** A binary or very large file has no counts. */
export interface LineCounts {
  added: number | null
  removed: number | null
}

/** State of one folder before a run, so the files the run changed can be restored. */
export interface Checkpoint {
  id: string
  root: string
  tree: string
  /** State after the run. */
  after?: string
  files: string[]
}

export interface AgentRun {
  permission: Permission
  status: 'running' | 'done' | 'plan_ready' | 'stopped' | 'error' | 'interrupted'
  items: RunItem[]
  todos?: Todo[]
  plan?: string
  /** Replaces turns up to `summaryTurn`, and the chat before the run, in the model's context. */
  summary?: string
  summaryTurn?: number
  startedAt?: number
  /** Milliseconds worked before `startedAt`, or in total once the run is over. */
  elapsed?: number
  checkpoints?: Checkpoint[]
  /** Checkpoint of runs saved before projects could have several folders. */
  snapshot?: string
  changes?: string[]
  /** Lines changed in each of the `changes`. */
  counts?: Record<string, LineCounts>
  reverted?: boolean
  /** Tokens in the model's context after its last turn. */
  context?: number
}

export interface Variant {
  content: string
  reasoning?: string
  tools?: ToolStep[]
  run?: AgentRun
  error?: string
  usage?: Usage
}

export type Attachment = { name: string; dataUrl: string } | { name: string; text: string }

export interface Message {
  id: string
  role: 'user' | 'assistant'
  variants: Variant[]
  active: number
  attachments?: Attachment[]
}

/** `agent` chats are answered by a plugin's mode, named in `AgentConfig.mode`. */
export type ChatMode = 'chat' | 'roleplay' | 'agent'

export interface Conversation extends ChatOptions {
  id: string
  title: string
  mode: ChatMode
  providerId: string | null
  model: string | null
  characterId: string | null
  personaId: string | null
  private: boolean
  pinned: boolean
  archived: boolean
  workspaceId: string | null
  projectId: string | null
  agent: AgentConfig | null
  createdAt: number
  updatedAt: number
}

export interface Persona {
  id: string
  name: string
  description: string
}

export interface Workspace {
  id: string
  name: string
  providerId: string | null
  model: string | null
  systemPrompt: string
  params: Params
  webSearch: boolean
  vision: boolean
}

export interface Project {
  id: string
  name: string
  instructions: string
  workspaceId: string | null
  /** Folders its agent chats work in. */
  folders: string[]
}

export interface ProjectFile {
  id: string
  projectId: string
  name: string
  content: string
}

export const toCommand = (raw: string) =>
  raw.trim().replace(/^\/+/, '').replace(/\s+/g, '-').toLowerCase() || 'prompt'

export interface SavedPrompt {
  id: string
  command: string
  content: string
}

export const activeVariant = (m: Message): Variant => m.variants[m.active] ?? { content: '' }

export const chatMessage = (m: Message): ChatMessage => ({
  id: m.id,
  role: m.role,
  content: activeVariant(m).content,
})

export const newId = (): string => crypto.randomUUID()

export function upsert<T extends { id: string }>(list: T[], item: T): void {
  const i = list.findIndex((x) => x.id === item.id)
  if (i === -1) list.push(item)
  else list[i] = item
}
