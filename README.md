# SimpleLLM

Local-first desktop client for OpenAI-compatible LLM APIs. Tauri 2 + Vue 3 + shadcn-vue.

- Streaming chat with swipes, edit, continue, branch, reasoning display, image and text file attachments
- Workspaces: saved model setups with system prompt, parameters, web search and image support
- Projects: chat folders with shared instructions and text files that every chat in them sees
- Prompt library: saved prompts inserted by typing `/` in the message box
- Web search via tool calling, through a keyless pool (Firecrawl, Exa, Parallel, Keenable), Firecrawl with a key, or a local SearXNG that the app installs in Docker
- Roleplay with character cards: V1, V2, V3 (PNG, JSON, CHARX), lorebooks, personas
- Private chats that are never written to disk
- Per-provider defaults for system prompt, context limit, auto compact, parameters, web search and images, which each chat can override
- Context limit, read from the provider when it reports one, that drops the oldest messages to fit, and token usage per reply
- Pinned and archived chats, search across message text, command palette (Ctrl+K)
- Chat import (SimpleLLM JSON or SillyTavern JSONL), zip backup and restore
- An agent that works across the folders of a project, follows its AGENTS.md and skills, takes `@file` mentions and images, summarizes long chats by itself or with `/compact`, and can undo its file changes
- A status panel in agent chats with the Git branch, changed files, context and tokens used, and a sidebar to browse the diff of the folder or of one turn and comment on its lines for the agent
- Plugins that add chat modes, tools, commands, views and settings, including the bundled Agent. See [plugins](plugins)
- Data in local SQLite; API keys in the OS keychain; each plugin's config, skills and sessions in `~/.config/simplellm/plugins/<plugin id>/`

## Develop

Requires Bun, Vite+ (`vp`), Rust and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/). On Linux, a Secret Service provider (GNOME Keyring or KWallet) must be running for API keys.

```bash
vp install
vp run dev          # app window with hot reload
vp test             # unit tests
vp run check        # format, lint, types, knip, jscpd
vp run check:rust   # cargo fmt + clippy
vp run build        # release bundle
```
