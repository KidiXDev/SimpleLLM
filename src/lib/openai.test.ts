import { fetch } from '@tauri-apps/plugin-http'
import { describe, expect, it, vi } from 'vite-plus/test'

import { listModels, readStream, sseData, streamChat, type StreamEvent } from './openai'

vi.mock('@tauri-apps/plugin-http', () => ({ fetch: vi.fn() }))

function stream(...chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder()
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk))
      controller.close()
    },
  })
}

const event = (delta: object, finish: string | null = null) =>
  `data: ${JSON.stringify({ choices: [{ delta, finish_reason: finish }] })}\n\n`

describe('provider requests', () => {
  it('omits the desktop origin for TokenRouter discovery and chat', async () => {
    const request = vi.mocked(fetch)
    request.mockClear()
    request.mockResolvedValueOnce(Response.json({ data: [{ id: 'vendor/model' }] }))
    request.mockResolvedValueOnce(new Response(event({ content: 'Hello' }, 'stop')))
    const ep = {
      baseUrl: 'https://api.tokenrouter.com/v1',
      apiKey: 'provider-key',
      headers: { authorization: 'Bearer old-key' },
    }
    expect(await listModels(ep)).toEqual({ models: ['vendor/model'], contextLimits: {} })
    await streamChat(
      ep,
      { model: 'vendor/model', messages: [] },
      new AbortController().signal,
      () => {},
    )
    expect(request.mock.calls.map(([url]) => url)).toEqual([
      'https://api.tokenrouter.com/v1/models',
      'https://api.tokenrouter.com/v1/chat/completions',
    ])
    for (const [, init] of request.mock.calls) {
      const headers = new Headers(init?.headers)
      expect(headers.get('Origin')).toBe('')
      expect(headers.get('Authorization')).toBe('Bearer provider-key')
    }
    expect(request.mock.calls[1]?.[1]?.body).toBe(
      JSON.stringify({
        model: 'vendor/model',
        messages: [],
        stream: true,
        stream_options: { include_usage: true },
      }),
    )
  })

  it('reads the context limit under the name each provider uses', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      Response.json({
        data: [
          { id: 'openrouter', context_length: 1_048_576 },
          { id: 'groq', context_window: 131_072 },
          { id: 'mistral', max_context_length: 32_768 },
          { id: 'vllm', max_model_len: 8192 },
          { id: 'unknown', context_length: null },
          { id: 'zero', context_length: 0 },
        ],
      }),
    )
    const ep = { baseUrl: 'https://example.com/v1', apiKey: null, headers: {} }
    expect((await listModels(ep)).contextLimits).toEqual({
      openrouter: 1_048_576,
      groq: 131_072,
      mistral: 32_768,
      vllm: 8192,
    })
  })

  it('reports a forbidden model list with the endpoint and provider detail', async () => {
    const request = vi.mocked(fetch)
    request.mockResolvedValueOnce(
      Response.json({ error: { message: 'Key lacks model access' } }, { status: 403 }),
    )
    await expect(
      listModels({ baseUrl: 'https://example.com/v1', apiKey: 'key', headers: {} }),
    ).rejects.toThrow('GET /models returned HTTP 403: Key lacks model access')
    expect(new Headers(request.mock.lastCall?.[1]?.headers).has('Origin')).toBe(false)
  })
})

describe('sseData', () => {
  it('joins lines split across chunks and stops at [DONE]', async () => {
    const out: string[] = []
    for await (const d of sseData(
      stream('data: {"a"', ':1}\n\n: comment\ndata: 2\r\n', 'data: [DONE]\n', 'data: 3\n'),
    )) {
      out.push(d)
    }
    expect(out).toEqual(['{"a":1}', '2'])
  })

  it('emits a trailing event without newline', async () => {
    const out: string[] = []
    for await (const d of sseData(stream('data: last'))) out.push(d)
    expect(out).toEqual(['last'])
  })
})

describe('readStream', () => {
  it('streams content and reasoning', async () => {
    const events: StreamEvent[] = []
    const result = await readStream(
      stream(
        event({ reasoning_content: 'hm' }),
        event({ content: 'Hel' }),
        event({ content: 'lo' }, 'stop'),
        `data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 12, completion_tokens: 3 } })}\n`,
      ),
      (e) => events.push(e),
    )
    expect(events).toEqual([
      { type: 'reasoning', text: 'hm' },
      { type: 'content', text: 'Hel' },
      { type: 'content', text: 'lo' },
    ])
    expect(result).toMatchObject({
      toolCalls: [],
      finishReason: 'stop',
      usage: { prompt: 12, completion: 3 },
    })
  })

  it.each([
    ['the first token', { completion_tokens: 3 }, 2000],
    [
      'the request when reasoning is hidden',
      { completion_tokens: 3, completion_tokens_details: { reasoning_tokens: 2 } },
      5000,
    ],
  ])('times generation from %s', async (_, usage, generationMs) => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(4000)
    const result = await readStream(
      stream(event({ content: 'Hi' }), `data: ${JSON.stringify({ choices: [], usage })}\n`),
      () => now.mockReturnValue(6000),
      1000,
    )
    now.mockRestore()
    expect(result.usage?.generationMs).toBe(generationMs)
  })

  it('accumulates tool call deltas by index', async () => {
    const events: StreamEvent[] = []
    const result = await readStream(
      stream(
        event({
          tool_calls: [
            { index: 0, id: 'call_1', function: { name: 'web_search', arguments: '{"qu' } },
          ],
        }),
        event({ tool_calls: [{ index: 0, function: { arguments: 'ery":"x"}' } }] }),
        event({
          tool_calls: [
            { index: 1, id: 'call_2', function: { name: 'web_search', arguments: '{}' } },
          ],
        }),
        event({}, 'tool_calls'),
      ),
      (e) => events.push(e),
    )
    expect(result.finishReason).toBe('tool_calls')
    expect(events.slice(0, 2)).toEqual([
      { type: 'tool', index: 0, id: 'call_1', name: 'web_search', args: '{"qu' },
      { type: 'tool', index: 0, id: 'call_1', name: 'web_search', args: '{"query":"x"}' },
    ])
    expect(result.toolCalls).toEqual([
      {
        id: 'call_1',
        type: 'function',
        function: { name: 'web_search', arguments: '{"query":"x"}' },
      },
      { id: 'call_2', type: 'function', function: { name: 'web_search', arguments: '{}' } },
    ])
  })

  it('throws on in-stream errors', async () => {
    await expect(
      readStream(stream('data: {"error":{"message":"bad"}}\n'), () => {}),
    ).rejects.toThrow('bad')
  })
})
