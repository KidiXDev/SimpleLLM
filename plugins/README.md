# Plugins

Every plugin is a folder with a `manifest.json` and a CommonJS `main.js`. The folders here, [agent](agent), [clock](clock) and [mcp](mcp), are bundled with the app. They use the same format, sandbox and API as any other plugin.

- **Bundled**: add a folder here with those two files. It is picked up at build time, and its entry file must be `main.js`.
- **Local**: choose **Settings → Plugins → Load folder**. After editing the files, click **Reload**. [word-count](../examples/plugins/word-count) is a complete example.

[sdk.ts](sdk.ts) is the full API reference. It has no imports, so you can copy it next to your plugin for editor support:

```js
/** @type {import('./sdk').Plugin} */
const plugin = {
  activate(context) {},
}
module.exports = plugin
```

## manifest.json

```json
{
  "id": "example.draft",
  "name": "Draft",
  "description": "Writes a draft, then improves it.",
  "publisher": "Example",
  "version": "1.0.0",
  "host": "^1.4.0",
  "permissions": ["model"],
  "main": "main.js",
  "contributes": {
    "modes": [{ "id": "draft", "label": "Draft", "folder": false }],
    "settings": [
      { "key": "tone", "label": "Tone", "type": "text", "default": "friendly" },
      { "key": "rounds", "label": "Rounds", "type": "number", "default": 2, "min": 1, "max": 5 }
    ]
  }
}
```

- `id`: lowercase letters, digits, dots and dashes. Must be unique.
- `host`: the plugin API range the plugin works with. The current API is `1.4.0`.
- `contributes.modes`: chat modes the plugin registers. With `"folder": true` the mode can use file and command tools in the folder or project the user chooses, or in a temporary folder until they do.
- `contributes.settings`: shown on the plugin's own page, `/plugin/<id>`, which opens from **Settings → Plugins**. Types are `number`, `text` (`"multiline": true` gives a larger field, and `"language": "json"` a code editor), `boolean` and `select` (with `options`). Settings are stored as plain text, so do not use them for passwords. With `"restart": true`, changing the setting starts the plugin again. For plugins with a mode, the app reads these keys itself:
  - `commandTimeout` (`number`): how many seconds a command may run.
  - `homeSkills` (`boolean`): whether skills from the user's home folder are used.
  - `permission` (`select` with `auto`, `manual` or `plan`): the permission mode of new chats. Only for bundled plugins. Chats of other plugins start in `manual`.
- `permissions`: shown to the user before the plugin turns on. A new version that asks for more is turned off until the user approves again.

| Permission        | Allows                                                                     |
| ----------------- | -------------------------------------------------------------------------- |
| `model`           | `models.*`, and `run.model.turn` in a mode                                 |
| `chats:read`      | `chats.list`, `chats.get`, and the chat and message given to menu commands |
| `chats:write`     | `chats.create`, `send`, `update`, `stop` and `remove`                      |
| `library:read`    | `library.list`: prompts, personas, projects, workspaces and characters     |
| `library:write`   | `library.save` and `library.remove`                                        |
| `workspace:read`  | `files.pickFolder`, `read`, `list`, `glob`, `grep`, and tools that read    |
| `workspace:write` | `files.write`, and tools that write                                        |
| `process:exec`    | `process.*`, and tools that run commands                                   |
| `web`             | `web.fetch`, `web.search`, and tools that use the network                  |

`storage`, `settings` and `ui` need no permission.

## Data folder

Each plugin has a folder for its data on the user's computer, `~/.config/simplellm/plugins/<plugin id>/`. On Windows, `~` is `C:\Users\<name>`.

| Path                       | Content                                                                           |
| -------------------------- | --------------------------------------------------------------------------------- |
| `config.json`              | The settings the user changed, by key. `"skill:<name>": false` turns a skill off. |
| `storage.json`             | What the plugin saves with `context.storage`.                                     |
| `skills/<name>/SKILL.md`   | Skills the user adds for this plugin.                                             |
| `sessions/<chat id>.jsonl` | The chats in the plugin's modes, one message per line.                            |

`config.json` and `skills/` can be edited while the app is open, and are read again when its window gets the focus. A plugin whose `config.json` is not valid JSON does not start. Which plugins are on, the permissions the user approved and the list of chats stay in the app's database.

## Skills

A plugin can bring skills: `skills/<name>/SKILL.md`, with a `description` in its header. Other files of the skill go in the same folder, and must be Markdown in a bundled plugin. The [agent](agent/skills) has `init` and `commit`.

- They are available in every mode that works in folders while the plugin is on. The user can turn each one off on the plugin's page.
- A skill with the same name in the project, in the home folder or in the plugin's data folder is used instead.
- With `disable-model-invocation: true` in the header, only the user can start the skill.

## Contributions

Register these on the `context` given to `activate`, before it finishes. Only tools can also be registered later, for example once a server has answered.

- **Modes** answer the messages of a chat: `context.modes.register({ id, run(run) {} })`. `run.model.turn({ system, tools })` streams a model reply into the chat, `run.tools.call(call)` runs a tool the model asked for, and `run.write(text)` adds text without a model. [agent/main.js](agent/main.js) is a complete mode.
  - `run.folders` lists the chat's folders, the primary one first. With one, paths are relative to it. With several, paths start with a folder's name, such as `api/src/main.ts`. Paths without one are in the primary folder. Every `run_command` call starts in the primary folder, unless it names another one in `folder`.
  - `run.temporary` is true while the chat works in a temporary folder. `run.scratchpad` is the absolute path of a folder for throwaway files. File tools take full paths in it and write there without asking. Both are deleted with the chat.
  - `run.skills()` lists the skills of plugins and those found in `.agents/skills` and `.claude/skills`, in the chat's folders and the user's home folder. Tell the model about them, and it can load one with the `read_skill` tool.
  - Skills and files that the user's message names, as `/name` and `@path`, are loaded before `run` is called. The model sees them as tool results.
- **Tools** are offered to modes: `context.tools.register({ name, description, effect, parameters, run(args, tool) {} })`. `parameters` is a JSON Schema object. `effect` is `none`, `read`, `write`, `exec` or `network`, and needs the matching permission. `run` returns a string.
- **Commands** appear in the places listed in `menus`: `palette` (the default, Ctrl+K), `chat` (a chat's menu), `message` (a message's menu) and `composer` (typed as `/id` in the message box).
- **Views** are pages listed in the sidebar and the command palette. `html` is the page body. Its scripts send messages with `simplellm.post(message)` and receive them with `simplellm.onMessage(handler)`. The plugin answers with `view.post(message)` while it handles a message. The page can use the app's colors through CSS variables such as `--background`, `--foreground`, `--muted-foreground`, `--primary`, `--border` and `--radius`.

## API

The rest of `context` can be used at any time, from any contribution:

```js
const id = await context.chats.create({ title: 'Ideas' })
const reply = await context.chats.send(id, 'Suggest three names')
await context.storage.set('last', reply)
await context.ui.openChat(id)
```

Every call returns a promise and rejects with an error when a permission is missing or an argument is wrong. Arguments and results must be JSON data.

## Limits

- Plugins run in a Web Worker. They have no access to the page, the network, files or the app's storage except through this API. Views run in a sandboxed frame with inline scripts, styles and `data:` images only.
- Private chats and provider addresses and keys are never available through `chats` and `models`. A menu command run on a private chat does receive that chat.
- `files` and `process` only accept the folders of a chat, or one the user picked through `files.pickFolder` since the plugin was turned on.
- While the plugin is running a mode or a tool, `files.write`, `process.run`, `process.start`, `process.write` and `web` are refused. Use `tools.call` there, so that the chat's permission mode, approvals and undo apply. Tools with the `network` effect can still use `web.fetch` and `process.write`, because the chat has already allowed the call.
- Chats a plugin creates ask the user before changes and commands. `chats.send` to a chat the user has set to Auto also needs `workspace:write` and `process:exec`.
- `process.run` uses `cmd.exe` on Windows and `sh` elsewhere. `process.start` uses no shell, and its program stops with the plugin.
