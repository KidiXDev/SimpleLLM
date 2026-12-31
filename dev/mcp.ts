interface Request {
  id?: number
  method: string
}

const RESULTS: Record<string, unknown> = {
  initialize: {
    protocolVersion: '2025-11-25',
    capabilities: { tools: {} },
    serverInfo: { name: 'tickets', version: '1.0.0' },
  },
  'tools/list': {
    tools: [
      {
        name: 'create',
        description: 'Open a ticket',
        inputSchema: {
          type: 'object',
          properties: { path: { type: ['string', 'null'] }, title: { type: 'string' } },
          required: ['title'],
        },
      },
    ],
  },
  'tools/call': { content: [{ type: 'text', text: 'Opened ticket #7' }] },
}

/** The answer of a fake MCP server to one line of input. */
export function reply(line: string): string | null {
  const { id, method } = JSON.parse(line) as Request
  if (id === undefined) return null
  const result = RESULTS[method]
  const answer = result ? { result } : { error: { code: -32601, message: 'Method not found' } }
  return JSON.stringify({ jsonrpc: '2.0', id, ...answer })
}
