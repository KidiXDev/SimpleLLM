/**
 * @typedef {import('../sdk').PluginContext} Context
 * @typedef {{
 *   command?: string
 *   args?: string[]
 *   env?: Record<string, string>
 *   url?: string
 *   headers?: Record<string, string>
 *   disabled?: boolean
 * }} ServerConfig
 * @typedef {{ jsonrpc: '2.0', id?: number, method: string, params: Record<string, unknown> }} Outgoing
 * @typedef {{
 *   name: string
 *   description?: string
 *   inputSchema?: { properties?: import('../sdk').JsonSchema['properties'] }
 * }} McpTool
 * @typedef {{
 *   type: string
 *   text?: string
 *   uri?: string
 *   resource?: { text?: string, uri?: string }
 * }} Part
 * @typedef {{
 *   protocolVersion?: string
 *   tools?: McpTool[]
 *   nextCursor?: string
 *   content?: Part[]
 *   structuredContent?: unknown
 *   isError?: boolean
 *   resultType?: string
 * }} Result
 * @typedef {{ id?: number, method?: string, result?: Result, error?: { message: string } }} Incoming
 * @typedef {{
 *   send(message: Outgoing, version: string): Promise<Incoming>
 *   close(): Promise<void>
 * }} Link
 */

const HANDSHAKE_VERSION = '2025-11-25'
const STATELESS_VERSION = '2026-07-28'
const CLIENT = { name: 'SimpleLLM', version: '1.0.0' }
const CONNECT_TIMEOUT = 60_000
const MAX_PAGES = 50
const MAX_TOOL_NAME = 64
const MAX_ERROR_CHARS = 2_000

class SessionExpired extends Error {}

/** @param {unknown} error */
const messageOf = (error) => (error instanceof Error ? error.message : String(error))

/**
 * @param {string} text
 * @returns {Incoming | null}
 */
function parseMessage(text) {
  try {
    /** @type {unknown} */
    const value = JSON.parse(text)
    return typeof value === 'object' ? value : null
  } catch {
    return null
  }
}

/**
 * @param {Context} context
 * @param {ServerConfig & { command: string }} config
 * @returns {Promise<Link>}
 */
async function openProgram({ process }, { command, args = [], env = {} }) {
  const id = await process.start(command, { args, env })
  /** @type {Map<number, { resolve(message: Incoming): void, reject(error: unknown): void }>} */
  const waiting = new Map()
  /** @type {unknown} */
  let ended = null

  /** @param {object} message */
  const write = (message) => process.write(id, `${JSON.stringify(message)}\n`)

  /** @param {Incoming} request */
  const answer = (request) =>
    write({
      jsonrpc: '2.0',
      id: request.id,
      ...(request.method === 'ping'
        ? { result: {} }
        : { error: { code: -32601, message: 'Method not found' } }),
    })

  async function listen() {
    for (;;) {
      const message = parseMessage(await process.read(id))
      if (message?.id === undefined) continue
      if (message.method) {
        await answer(message)
        continue
      }
      waiting.get(message.id)?.resolve(message)
      waiting.delete(message.id)
    }
  }

  listen().catch((error) => {
    ended = error
    for (const call of waiting.values()) call.reject(error)
    waiting.clear()
  })

  return {
    async send(message) {
      if (ended) throw ended
      const { id: requestId } = message
      if (requestId === undefined) {
        await write(message)
        return {}
      }
      return new Promise((resolve, reject) => {
        waiting.set(requestId, { resolve, reject })
        write(message).catch(reject)
      })
    },
    close: () => process.stop(id),
  }
}

/** @param {string} body */
const eventMessages = (body) =>
  body.split(/\r?\n\r?\n/).map((event) =>
    parseMessage(
      event
        .split(/\r?\n/)
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice('data:'.length))
        .join('\n'),
    ),
  )

/**
 * @param {Context} context
 * @param {ServerConfig & { url: string }} config
 * @returns {Link}
 */
function openAddress({ web }, { url, headers = {} }) {
  let session = ''
  return {
    async send(message, version) {
      const { name } = message.params
      const response = await web.fetch(url, {
        method: 'POST',
        headers: {
          Origin: '',
          ...headers,
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          'Mcp-Method': message.method,
          ...(typeof name === 'string' && { 'Mcp-Name': name }),
          ...(message.method !== 'initialize' && { 'MCP-Protocol-Version': version }),
          ...(session && { 'Mcp-Session-Id': session }),
        },
        body: JSON.stringify(message),
      })
      if (response.status === 404 && session) {
        session = ''
        throw new SessionExpired('The session has expired')
      }
      session = response.headers['mcp-session-id'] ?? session
      if (message.id === undefined) return {}
      const isStream = response.headers['content-type']?.includes('text/event-stream')
      const replies = isStream ? eventMessages(response.body) : [parseMessage(response.body)]
      const reply = replies.find((r) => r && !r.method && (r.id === message.id || r.error?.message))
      if (reply) return reply
      throw new Error(
        response.status < 400 ? 'The server sent no answer' : `HTTP ${response.status}`,
      )
    },
    async close() {
      session = ''
    },
  }
}

/** @param {Link} link */
function createClient(link) {
  let version = HANDSHAKE_VERSION
  let lastId = 0

  /**
   * @param {string} method
   * @param {Record<string, unknown>} params
   * @returns {Outgoing}
   */
  const outgoing = (method, params) => ({
    jsonrpc: '2.0',
    method,
    params: {
      ...params,
      ...(version === STATELESS_VERSION && {
        _meta: {
          'io.modelcontextprotocol/protocolVersion': version,
          'io.modelcontextprotocol/clientInfo': CLIENT,
          'io.modelcontextprotocol/clientCapabilities': {},
        },
      }),
    },
  })

  /**
   * @param {string} method
   * @param {Record<string, unknown>} [params]
   */
  const notify = (method, params = {}) => link.send(outgoing(method, params), version)

  /**
   * @param {string} method
   * @param {Record<string, unknown>} [params]
   * @param {AbortSignal} [signal]
   */
  async function request(method, params = {}, signal) {
    const id = ++lastId
    /** @type {Incoming} */
    const { result, error } = await new Promise((resolve, reject) => {
      const stop = () => {
        notify('notifications/cancelled', { requestId: id }).catch(() => {})
        reject(new Error('Stopped'))
      }
      signal?.addEventListener('abort', stop, { once: true })
      link
        .send({ ...outgoing(method, params), id }, version)
        .then(resolve, reject)
        .finally(() => signal?.removeEventListener('abort', stop))
    })
    if (error) throw new Error(error.message.slice(0, MAX_ERROR_CHARS))
    return result ?? {}
  }

  async function initialize() {
    version = HANDSHAKE_VERSION
    const { protocolVersion } = await request('initialize', {
      protocolVersion: version,
      capabilities: {},
      clientInfo: CLIENT,
    })
    version = protocolVersion ?? version
    await notify('notifications/initialized')
  }

  /** Servers that only speak the newer protocol refuse the handshake. */
  async function connect() {
    try {
      await initialize()
    } catch (error) {
      version = STATELESS_VERSION
      await request('server/discover').catch(() => {
        throw error
      })
    }
  }

  async function listTools() {
    /** @type {McpTool[]} */
    const tools = []
    /** @type {string | undefined} */
    let cursor
    for (let page = 0; page < MAX_PAGES; page++) {
      const result = await request('tools/list', cursor ? { cursor } : {})
      tools.push(...(result.tools ?? []))
      cursor = result.nextCursor
      if (!cursor) break
    }
    return tools
  }

  /**
   * @param {string} name
   * @param {Record<string, unknown>} args
   * @param {AbortSignal} signal
   */
  async function callTool(name, args, signal) {
    const call = () => request('tools/call', { name, arguments: args }, signal)
    try {
      return resultText(await call())
    } catch (error) {
      if (!(error instanceof SessionExpired)) throw error
      await connect()
      return resultText(await call())
    }
  }

  return { connect, listTools, callTool }
}

/** @param {Part} part */
function partText(part) {
  if (part.type === 'text') return part.text
  if (part.type === 'resource') return part.resource?.text ?? part.resource?.uri
  if (part.type === 'resource_link') return part.uri
  return `[${part.type}]`
}

/** @param {Result} result */
function resultText({ content = [], structuredContent, isError, resultType }) {
  if (resultType === 'input_required') {
    throw new Error('The server asked for more input, which is not supported')
  }
  const text = content.map(partText).join('\n')
  if (isError) throw new Error(text.slice(0, MAX_ERROR_CHARS) || 'The tool failed')
  return text || (structuredContent ? JSON.stringify(structuredContent) : '')
}

/**
 * @param {string} server
 * @param {string} tool
 * @param {Set<string>} used
 */
function toolName(server, tool, used) {
  const name = `mcp__${server}__${tool}`.replace(/[^a-zA-Z0-9_-]/g, '_')
  let unique = name.slice(0, MAX_TOOL_NAME)
  for (let i = 2; used.has(unique); i++) {
    unique = `${name.slice(0, MAX_TOOL_NAME - `_${i}`.length)}_${i}`
  }
  used.add(unique)
  return unique
}

/**
 * @param {string} text
 * @returns {[string, ServerConfig][]}
 */
function readServers(text) {
  /** @type {{ mcpServers?: Record<string, ServerConfig> } | null} */
  let config
  try {
    config = /** @type {typeof config} */ (JSON.parse(text))
  } catch (error) {
    throw new Error(`Servers is not valid JSON: ${messageOf(error)}`, { cause: error })
  }
  const servers = config?.mcpServers
  if (typeof servers !== 'object' || Array.isArray(servers)) {
    throw new Error('Servers needs an "mcpServers" object')
  }
  return Object.entries(servers)
}

/**
 * @template T
 * @param {Promise<T>} promise
 * @returns {Promise<T>}
 */
async function inTime(promise) {
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer
  /** @type {Promise<never>} */
  const timeout = new Promise((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error('The server did not answer')), CONNECT_TIMEOUT)
  })
  try {
    return await Promise.race([promise, timeout])
  } finally {
    clearTimeout(timer)
  }
}

/**
 * @param {Context} context
 * @param {ServerConfig} config
 * @returns {Promise<Link>}
 */
async function open(context, { command, url, ...rest }) {
  if (command) return openProgram(context, { ...rest, command })
  if (url) return openAddress(context, { ...rest, url })
  throw new Error('It needs a "command" or a "url"')
}

/**
 * @param {Context} context
 * @param {string} server
 * @param {ServerConfig} config
 * @param {Set<string>} used
 */
async function addServer(context, server, config, used) {
  const link = await open(context, config)
  const client = createClient(link)
  try {
    const tools = await inTime(client.connect().then(client.listTools))
    for (const { name, description = '', inputSchema = {} } of tools) {
      context.tools.register({
        name: toolName(server, name, used),
        description,
        effect: 'network',
        parameters: { ...inputSchema, type: 'object', properties: inputSchema.properties ?? {} },
        run: (args, { signal }) => client.callTool(name, args, signal),
      })
    }
    return tools.length
  } catch (error) {
    await link.close()
    throw error
  }
}

/** @type {import('../sdk').Plugin} */
const plugin = {
  async activate(context) {
    const servers = readServers(String(await context.settings.get('servers')))
    /** @type {Map<string, string>} */
    const states = new Map()
    /** @type {Set<string>} */
    const used = new Set()

    /**
     * @param {string} server
     * @param {ServerConfig} config
     */
    async function start(server, config) {
      states.set(server, 'connecting')
      try {
        const count = await addServer(context, server, config, used)
        states.set(server, `${count} ${count === 1 ? 'tool' : 'tools'}`)
      } catch (error) {
        states.set(server, messageOf(error))
        await context.ui.notify(`MCP server ${server} failed: ${messageOf(error)}`)
      }
    }

    context.commands.register({
      id: 'servers',
      label: 'Show MCP servers',
      run: (command) =>
        command.notify(
          [...states].map(([server, state]) => `${server}: ${state}`).join(', ') ||
            'No MCP servers',
        ),
    })
    for (const [server, config] of servers) if (!config?.disabled) void start(server, config ?? {})
  },
}

module.exports = plugin
