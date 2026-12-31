import type { ChatMessage, Effect, Permission, Todo } from '@plugins/sdk'

export type { Effect, Permission }

export interface Provider {
  id: string
  name: string
  baseUrl: string
  headers: Record<string, string>
  models: string[]
  contextLimits: Record<string, number>
  modelId: string | null
  defaults: ChatOptions
}

export function providerModelIds(provider: Provider): string[] {
  const { modelId, models } = provider
  return modelId ? [modelId, ...models.filter((model) => model !== modelId)] : models
}

export const EFFORTS = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const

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
  /** Lengths of the reply and its reasoning when the tool was called. */
  at?: number
  reasoningAt?: number
  result?: string
}

export interface Usage {
  prompt: number
  completion: number
  generationMs?: number
}

export interface AgentConfig {
  mode: string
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
      startedAt?: number
      result?: string
      approval?: { reasons: string[]; always: boolean }
    }

export type ToolItem = Extract<RunItem, { type: 'tool' }>

export interface LineCounts {
  added: number | null
  removed: number | null
}

export interface Checkpoint {
  id: string
  root: string
  tree: string
  after?: string
  files: string[]
}

export interface AgentRun {
  permission: Permission
  status: 'running' | 'done' | 'plan_ready' | 'stopped' | 'error' | 'interrupted'
  items: RunItem[]
  todos?: Todo[]
  plan?: string
  summary?: string
  summaryTurn?: number
  startedAt?: number
  /** Milliseconds worked before `startedAt`, or in total once the run is over. */
  elapsed?: number
  checkpoints?: Checkpoint[]
  /** Checkpoint of runs saved before projects could have several folders. */
  snapshot?: string
  changes?: string[]
  counts?: Record<string, LineCounts>
  reverted?: boolean
  context?: number
}

export interface Variant {
  content: string
  reasoning?: string
  tools?: ToolStep[]
  run?: AgentRun
  error?: string
  usage?: Usage
  startedAt?: number
  elapsed?: number
}

export type Attachment = { name: string; dataUrl: string } | { name: string; text: string }

export interface Message {
  id: string
  role: 'user' | 'assistant'
  variants: Variant[]
  active: number
  attachments?: Attachment[]
}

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
