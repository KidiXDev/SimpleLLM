# Development

SimpleLLM is built with [Tauri 2](https://v2.tauri.app/), Vue 3 and shadcn-vue.

## Set up

You need:

- [Vite+](https://viteplus.dev/guide/) (`vp`), which also installs Bun
- Rust 1.94 or newer
- The [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/)
- On Linux, a running Secret Service provider such as GNOME Keyring or KWallet

```bash
vp install
vp run dev
```

## Commands

| Command             | What it does                                      |
| ------------------- | ------------------------------------------------- |
| `vp run dev`        | Open the app with hot reload                      |
| `vp test`           | Run the unit tests                                |
| `vp run check`      | Check format, lint, types, unused code and copies |
| `vp run check:rust` | Run `cargo fmt` and `clippy`                      |
| `vp run build`      | Build the installer                               |

The build makes an installer on Windows, a `.dmg` on macOS, and a `.deb` and an AppImage on Linux, in `src-tauri/target/release/bundle/`.

## Layout

| Path                    | Content                                                              |
| ----------------------- | -------------------------------------------------------------------- |
| `src/`                  | The Vue app                                                          |
| `src/plugins/host/`     | The sandbox, permissions and tools plugins run with                  |
| `src-tauri/`            | The Rust side: files, processes, Git, keys, database                 |
| `src-tauri/migrations/` | Database migrations. Never edit one that was released                |
| `plugins/`              | Bundled plugins, the plugin API and [its docs](../plugins/README.md) |
| `examples/plugins/`     | Example plugins                                                      |

## Commit messages

Use [conventional commits](https://www.conventionalcommits.org/), such as `feat(chat): add export`. The release notes are generated from them by `scripts/release-notes.mjs`.

## Release

1. Change `version` in `src-tauri/Cargo.toml`, the only place that holds it, and commit.
2. Push a tag with the same version:

   ```bash
   git tag v0.2.0
   git push origin v0.2.0
   ```

The [release workflow](../.github/workflows/release.yml) builds the packages for Windows, macOS and Linux, writes the release notes and publishes the release once all of them succeed. Installed apps then offer the update. A tag with a dash, such as `v0.2.0-beta.1`, becomes a pre-release, which installed apps are not offered.

### Update signing

Apps only install updates signed with the project's private key. Its public half is `plugins.updater.pubkey` in `src-tauri/tauri.conf.json`. The workflow reads the content of the private key file from the repository secret `TAURI_SIGNING_PRIVATE_KEY`, and its password from `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` if it has one.

Keep a backup of the key. Without it, installed apps can never be updated again. A fork needs its own key, made with `vp exec tauri signer generate`, and its own address in `plugins.updater.endpoints`.
