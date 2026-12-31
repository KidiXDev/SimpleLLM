# MCP

[MCP](https://modelcontextprotocol.io) servers offer tools, for example for an issue tracker, a database or a browser. With the MCP plugin, the [Agent](agent.md) can use them. It is off until you turn it on.

## Add a server

1. Turn on **MCP** in **Settings → Plugins**.
2. Open its page and add the server under **Servers**. The format is the one other MCP apps use:

```json
{
  "mcpServers": {
    "files": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-filesystem", "/home/me/notes"]
    },
    "tracker": {
      "url": "https://example.com/mcp",
      "headers": { "Authorization": "Bearer YOUR_TOKEN" }
    }
  }
}
```

| Key                      | Use                                                  |
| ------------------------ | ---------------------------------------------------- |
| `command`, `args`, `env` | A program that runs on your computer                 |
| `url`, `headers`         | A server at an address, over Streamable HTTP         |
| `disabled`               | `true` keeps the server in the list without using it |

The editor marks mistakes in the JSON. It saves when you leave it or press `Ctrl+S`, and the servers start again if the list has changed. `Tab` indents, so press `Escape` first to leave the editor with the keyboard. A server that fails shows an error, and **Show MCP servers** in the command palette (`Ctrl+K`) lists the state of each one.

## Use the tools

The Agent sees each tool as `mcp__<server>__<tool>` and picks the ones it needs. In **Manual** and **Plan** it asks before every call, and you can allow a tool for the rest of the chat. In **Auto** it does not ask.

Only add servers you trust. A program you add runs with your rights, even while no chat uses it, and the answers of a server can influence what the Agent does next. What a server changes cannot be undone from the chat.

Keys and tokens in the list are stored as plain text in `.config/simplellm/plugins/simplellm.mcp/config.json` in your home folder.

## Limits

- Only tools are used, not resources or prompts. Images in answers are left out.
- Signing in to a server in the browser (OAuth) and the older HTTP+SSE transport are not supported.
- When a program ends by itself, turn the plugin off and on to start it again.
- If a command is not found on macOS or Linux, use its full path. Apps do not always see the `PATH` of your terminal.
