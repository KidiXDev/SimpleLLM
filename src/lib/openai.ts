import { fetch } from '@tauri-apps/plugin-http'

import type { Provider, Usage } from './types'

export interface Endpoint {
  baseUrl: string
  apiKey: string | null
  headers: Record<string, string>
}

export type ContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } }

interface ApiToolCall {
  id: string
  type: 'function'
  function: { name: string; arguments: string }
}

export type ApiMessage =
  | { role: 'system'; content: string }
  | { role: 'user'; content: string | ContentPart[] }
  | { role: 'assistant'; content: string | null; tool_calls?: ApiToolCall[] }
  | { role: 'tool'; tool_call_id: string; content: string }

export interface ToolDef {
  type: 'function'
  function: { name: string; description: string; parameters: Record<string, unknown> }
}

export interface ChatBody {
  model: string
  messages: ApiMessage[]
  tools?: ToolDef[]
  [param: string]: unknown
}

export type StreamEvent =
  | { type: 'content' | 'reasoning'; text: string }
  | { type: 'tool'; index: number; id: string; name: string; args: string }

export interface StreamResult {
  toolCalls: ApiToolCall[]
  finishReason: string | null
  usage: Usage | null
}

interface ChunkToolCall {
  index: number
  id?: string
  function?: { name?: string; arguments?: string }
}

interface Chunk {
  choices?: {
    delta?: {
      content?: string | null
      reasoning_content?: string | null
      reasoning?: string | null
      tool_calls?: ChunkToolCall[]
    }
    finish_reason?: string | null
  }[]
  usage?: {
    prompt_tokens?: number
    completion_tokens?: number
    completion_tokens_details?: { reasoning_tokens?: number } | null
  } | null
  error?: { message?: string }
}

export async function* sseData(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  for (;;) {
    const { done, value } = await reader.read()
    buffer += done ? `${decoder.decode()}\n` : decoder.decode(value, { stream: true })
    const lines = buffer.split(/\r?\n/)
    buffer = lines.pop() ?? ''
    for (const line of lines) {
      if (!line.startsWith('data:')) continue
      const data = line.slice(5).trim()
      if (data === '[DONE]') return
      if (data) yield data
    }
    if (done) return
  }
}

export async function readStream(
  body: ReadableStream<Uint8Array>,
  onEvent: (event: StreamEvent) => void,
  requestedAt = performance.now(),
): Promise<StreamResult> {
  const calls: ApiToolCall[] = []
  let finishReason: string | null = null
  let usage: Usage | null = null
  let firstTokenAt: number | undefined
  let reasoningStreamed = false
  for await (const data of sseData(body)) {
    const chunk = JSON.parse(data) as Chunk
    if (chunk.error) throw new Error(chunk.error.message ?? 'Stream error')
    if (chunk.usage) {
      const reasoningHidden =
        !reasoningStreamed && !!chunk.usage.completion_tokens_details?.reasoning_tokens
      const startedAt = reasoningHidden ? requestedAt : firstTokenAt
      usage = {
        prompt: chunk.usage.prompt_tokens ?? 0,
        completion: chunk.usage.completion_tokens ?? 0,
        ...(startedAt !== undefined && { generationMs: performance.now() - startedAt }),
      }
    }
    const choice = chunk.choices?.[0]
    if (!choice) continue
    const delta = choice.delta
    const reasoning = delta?.reasoning_content ?? delta?.reasoning
    if (reasoning || delta?.content || delta?.tool_calls?.length) {
      firstTokenAt ??= performance.now()
    }
    if (reasoning) {
      reasoningStreamed = true
      onEvent({ type: 'reasoning', text: reasoning })
    }
    if (delta?.content) onEvent({ type: 'content', text: delta.content })
    for (const part of delta?.tool_calls ?? []) {
      const call = (calls[part.index] ??= {
        id: '',
        type: 'function',
        function: { name: '', arguments: '' },
      })
      if (part.id) call.id = part.id
      call.function.name += part.function?.name ?? ''
      call.function.arguments += part.function?.arguments ?? ''
      const { name, arguments: args } = call.function
      onEvent({ type: 'tool', index: part.index, id: call.id, name, args })
    }
    finishReason = choice.finish_reason ?? finishReason
  }
  return { toolCalls: calls.filter(Boolean), finishReason, usage }
}

const join = (base: string, path: string) => base.replace(/\/+$/, '') + path

async function request(ep: Endpoint, path: string, init: RequestInit): Promise<Response> {
  const url = join(ep.baseUrl, path)
  const headers = new Headers({ 'Content-Type': 'application/json' })
  for (const [name, value] of Object.entries(ep.headers)) headers.set(name, value)
  if (ep.apiKey) headers.set('Authorization', `Bearer ${ep.apiKey}`)
  // Tauri omits an explicitly empty Origin. TokenRouter rejects the webview origin.
  if (new URL(url).origin === 'https://api.tokenrouter.com') headers.set('Origin', '')
  const res = await fetch(url, { ...init, headers })
  if (res.ok) return res
  const text = await res.text()
  let message = res.headers.get('content-type')?.includes('text/html') ? '' : text
  try {
    const json = JSON.parse(text) as { error?: { message?: string } | string; message?: string }
    message =
      (typeof json.error === 'string' ? json.error : json.error?.message) ?? json.message ?? text
  } catch {
    // not JSON, keep raw text
  }
  const detail = message.trim() || res.statusText
  throw new Error(
    `${init.method ?? 'GET'} ${path} returned HTTP ${res.status}${detail ? `: ${detail}` : ''}`,
  )
}

const CONTEXT_FIELDS = ['context_length', 'context_window', 'max_context_length', 'max_model_len']

export async function listModels(
  ep: Endpoint,
): Promise<Pick<Provider, 'models' | 'contextLimits'>> {
  const res = await request(ep, '/models', { method: 'GET' })
  const { data = [] } = (await res.json()) as { data?: { id: string; [field: string]: unknown }[] }
  const contextLimits: Record<string, number> = {}
  for (const model of data) {
    const limit = CONTEXT_FIELDS.map((field) => Number(model[field])).find((value) => value > 0)
    if (limit) contextLimits[model.id] = limit
  }
  return { models: data.map((m) => m.id).toSorted(), contextLimits }
}

export async function streamChat(
  ep: Endpoint,
  body: ChatBody,
  signal: AbortSignal,
  onEvent: (event: StreamEvent) => void,
): Promise<StreamResult> {
  const requestedAt = performance.now()
  const res = await request(ep, '/chat/completions', {
    method: 'POST',
    body: JSON.stringify({ ...body, stream: true, stream_options: { include_usage: true } }),
    signal,
  })
  if (!res.body) throw new Error('Empty response')
  return readStream(res.body, onEvent, requestedAt)
}

export async function completeChat(
  ep: Endpoint,
  body: ChatBody,
  signal?: AbortSignal,
): Promise<string> {
  const res = await request(ep, '/chat/completions', {
    method: 'POST',
    body: JSON.stringify({ ...body, stream: false }),
    signal,
  })
  const json = (await res.json()) as { choices?: { message?: { content?: string | null } }[] }
  return json.choices?.[0]?.message?.content ?? ''
}
