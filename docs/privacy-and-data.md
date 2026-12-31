# Privacy and data

## What leaves your computer

- **Messages** go to the provider of the chat, along with attached files and instructions.
- **Searches** and the addresses of pages to read go to the service chosen in **Settings → Web search**.
- **Tool calls** to [MCP servers](mcp.md) go to the servers you added, if you turned on the MCP plugin.
- **Update checks** ask GitHub for the latest version when the app starts.

SimpleLLM has no account, analytics or server of its own. Plugins you add can use the network only if you allow it.

## Where data is stored

| Data                                     | Windows                        | macOS                                              | Linux                          |
| ---------------------------------------- | ------------------------------ | -------------------------------------------------- | ------------------------------ |
| Chats, characters, projects and settings | `%APPDATA%\dev.simplellm.app\` | `~/Library/Application Support/dev.simplellm.app/` | `~/.config/dev.simplellm.app/` |
| API keys                                 | Credential Manager             | Keychain                                           | GNOME Keyring or KWallet       |

Agent chats, plugin settings and skills are in `.config/simplellm/plugins/` in your home folder on every system. Keys and tokens of MCP servers are stored there as plain text.

Private chats are kept in memory only. Files the Agent makes for a private chat are in the system's temporary folder and are deleted when the app closes.

## Backup

**Settings → Chats → Back up** saves everything except API keys to a `.zip` file. **Restore** adds the backup to what you have. Items that exist in both are replaced by the backup's version.

A backup is not encrypted, so keep it somewhere safe.

## Uninstall

- **Windows**: uninstall SimpleLLM from **Windows Settings → Apps**. The uninstaller asks whether to delete the app's data too.
- **macOS**: move SimpleLLM from **Applications** to the Trash.
- **Linux**: run `sudo apt remove simple-llm` for the `.deb`, or delete the AppImage or the extracted folder.

To remove everything, also delete the folders above and the `dev.simplellm.app` entries in your password store.
