export interface Provider {
  id: string
  name: string
  baseUrl: string
  headers: Record<string, string>
  models: string[]
  modelId: string | null
}

export function providerModelIds(provider: Provider): string[] {
  const { modelId, models } = provider
  return modelId ? [modelId, ...models.filter((model) => model !== modelId)] : models
}

export interface Params {
  temperature?: number
  top_p?: number
  max_tokens?: number
  frequency_penalty?: number
  presence_penalty?: number
}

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

export interface Variant {
  content: string
  reasoning?: string
  tools?: ToolStep[]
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

export type ChatMode = 'chat' | 'roleplay'

export interface Conversation {
  id: string
  title: string
  mode: ChatMode
  providerId: string | null
  model: string | null
  systemPrompt: string
  params: Params
  webSearch: boolean
  characterId: string | null
  personaId: string | null
  private: boolean
  pinned: boolean
  archived: boolean
  workspaceId: string | null
  projectId: string | null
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
}

export interface ProjectFile {
  id: string
  projectId: string
  name: string
  content: string
}

export interface SavedPrompt {
  id: string
  command: string
  content: string
}

export const activeVariant = (m: Message): Variant => m.variants[m.active] ?? { content: '' }

export const newId = (): string => crypto.randomUUID()

export function upsert<T extends { id: string }>(list: T[], item: T): void {
  const i = list.findIndex((x) => x.id === item.id)
  if (i === -1) list.push(item)
  else list[i] = item
}
