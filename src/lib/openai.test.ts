import { describe, expect, it } from 'vite-plus/test'

import { readStream, sseData, type StreamEvent } from './openai'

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
      ),
      (e) => events.push(e),
    )
    expect(events).toEqual([
      { type: 'reasoning', text: 'hm' },
      { type: 'content', text: 'Hel' },
      { type: 'content', text: 'lo' },
    ])
    expect(result).toEqual({ toolCalls: [], finishReason: 'stop' })
  })

  it('accumulates tool call deltas by index', async () => {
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
      () => {},
    )
    expect(result.finishReason).toBe('tool_calls')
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
