# Local plugins

A local plugin is a folder with a `manifest.json` and a CommonJS `main.js`. Load it from **Settings → Plugins → Load folder**, then turn it on. After editing the files, click **Reload**.

[word-count](word-count) is a complete example.

## manifest.json

```json
{
  "id": "example.word-count",
  "name": "Word Count",
  "description": "Counts words in messages.",
  "publisher": "Example",
  "version": "1.0.0",
  "host": "^1.0.0",
  "permissions": ["chats:read"],
  "main": "main.js"
}
```

- `id`: lowercase letters, digits, dots and dashes. Must be unique.
- `host`: the plugin API range the plugin works with. The current API is `1.0.0`.
- `permissions`: shown to the user before the plugin turns on. A new version that asks for more is turned off until the user approves again.
  - `chats:read`: menu commands receive the chat and message they run on.
  - `workspace:read`, `workspace:write`, `process:exec`, `web`: needed for tools with the matching `effect`, so the Agent's permission mode treats them like the built-in tools.

## main.js

```js
module.exports = {
  activate(context) {
    context.tools.register({ name, description, effect, parameters, run(args, tool) {} })
    context.commands.register({ id, label, menus, run(command) {} })
    context.views.register({ id, title, html, onMessage(message, view) {} })
  },
}
```

**Tools** are offered to the Agent. `parameters` is a JSON Schema object. `effect` is `none`, `read`, `write`, `exec` or `network`. `run` returns a string, and `tool` has `root`, `signal`, `output(text)`, `todos(list)` and `plan(markdown)`.

**Commands** appear in the places listed in `menus`: `palette` (the default, Ctrl+K), `chat` (a chat's menu) and `message` (a message's menu). `command` has `chat`, `message`, `notify(text)`, `copy(text)` and `newChat(mode)`.

**Views** are pages listed in the sidebar and the command palette. `html` is the page body. Its scripts send messages with `simplellm.post(message)` and receive them with `simplellm.onMessage(handler)`. The plugin answers with `view.post(message)` while it handles a message. The page can use the app's colors through CSS variables such as `--background`, `--foreground`, `--muted-foreground`, `--primary`, `--border` and `--radius`.

## Limits

Plugins run in a Web Worker. They have no access to the page, the network, files or the app's storage, and reach the app only through the API above. Views run in a sandboxed frame with the same limits: inline scripts, styles and `data:` images only. Local plugins cannot add chat modes or settings yet.
