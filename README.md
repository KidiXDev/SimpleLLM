# SimpleLLM

Local-first desktop client for OpenAI-compatible LLM APIs. Tauri 2 + Vue 3 + shadcn-vue.

- Streaming chat with swipes, edit, continue, reasoning display, image attachments, presets
- Web search through Firecrawl via tool calling
- Roleplay with character cards: V1, V2, V3 (PNG, JSON, CHARX), lorebooks, personas
- Private chats that are never written to disk
- Data in local SQLite; API keys in the OS keychain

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
