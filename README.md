<p align="center">
  <img src="src/assets/logo.svg" width="128" alt="">
</p>

<h1 align="center">SimpleLLM</h1>

<p align="center">
  A friendly desktop app for chatting with AI models, with your own API key and your chats on your own computer.
</p>

<p align="center">
  <a href="https://github.com/KidiXDev/SimpleLLM/releases"><img src="https://img.shields.io/github/v/release/KidiXDev/SimpleLLM?include_prereleases&style=flat-square&label=version&color=22b592" alt="Version"></a>
  <a href="https://github.com/KidiXDev/SimpleLLM/releases"><img src="https://img.shields.io/github/downloads/KidiXDev/SimpleLLM/total?style=flat-square&label=downloads&color=22b592" alt="Total downloads"></a>
  <img src="https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-22b592?style=flat-square" alt="Windows, macOS and Linux">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-22b592?style=flat-square" alt="MIT License"></a>
</p>

<p align="center">
  <a href="https://github.com/KidiXDev/SimpleLLM/releases/latest"><b>Download</b></a>
  ·
  <a href="docs/README.md">Documentation</a>
</p>

<p align="center">
  <img src="docs/images/showcase.webp" alt="A chat about a rainy day in Kyoto, in front of an Agent task in the dark theme">
</p>

## What is it?

SimpleLLM connects to the AI provider you choose, such as OpenAI, OpenRouter, Groq, Mistral or any other service with an OpenAI-compatible API. You bring an API key, pick a model and start talking. There is no SimpleLLM account and no server in between.

## What can you do with it?

- **Chat with any model.** Attach images and text files, edit messages, get another version of a reply, or branch a chat in a new direction.
- **Search the web.** The model can look things up while it answers, even without a search key.
- **Play with characters.** Import character cards, add lorebooks and personas, and start a roleplay.
- **Let the Agent do the work.** Point it at a folder and it can read and edit files and run commands. You can review what it changed and undo it.
- **Stay organized.** Group chats in projects, pin the important ones, and save prompts you use often.
- **Go private.** Private chats are never saved to your chat history.
- **Make it yours.** Light and dark themes, two mascots, and plugins that add new features.

<p align="center">
  <img src="docs/images/agent.webp" alt="The Agent fixed a bug and shows the changed lines next to the chat">
</p>

<p align="center">
  <img src="docs/images/characters.webp" width="49%" alt="The character collection">
  <img src="docs/images/roleplay.webp" width="49%" alt="A roleplay with a character">
</p>

<p align="center">
  <img src="docs/images/themes.webp" alt="The light and dark themes, with the mascots Mochi and Pip">
</p>

## Get started

1. [Download SimpleLLM](https://github.com/KidiXDev/SimpleLLM/releases/latest) for your system and [install it](docs/getting-started.md#install).
2. Open **Settings → Providers → Add provider**, then enter your provider's address and API key.
3. Start a new chat and pick a model.

SimpleLLM tells you when a new version is out and installs it with one click. The [getting started guide](docs/getting-started.md) covers each step in more detail.

## Your data

Chats and settings stay on your computer. API keys are kept in your system's password store. Your messages go only to the provider you choose, and to a search service when web search is used. Read more in [privacy and data](docs/privacy-and-data.md).

## Make it your own

Does something not fit your workflow or taste? Fork SimpleLLM and change it however you like. It is open source under the [MIT License](LICENSE), so you can modify it and share your version, as long as you keep the license notice.

If you share your version, please give it its own identity. Do not use the SimpleLLM name, logo, app icon or mascots, so people can tell the two apps apart. The [development guide](docs/development.md#publish-a-fork) lists what to change.

## Help and contributing

Found a bug or have an idea? [Open an issue](https://github.com/KidiXDev/SimpleLLM/issues). To build the app yourself or change it, see the [development guide](docs/development.md).
