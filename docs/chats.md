# Chats

## Working with messages

The buttons under a message let you copy, edit, branch or delete it. On the last reply you can also:

- **Regenerate** to get another version. Use the arrows to switch between versions.
- **Continue** when a reply stopped too early.

**Branch** copies the chat up to that message into a new one, so you can try something else without losing the original.

To copy part of a message, select it and press **Ctrl+C**, or right-click and choose **Copy selection**.

## Attachments

Drop files on the chat, paste them or use the attach button. You can add text files, and images if the model supports them. The whole file is sent with your message, so large files use a lot of the model's context.

## Files in replies

Ask for a file, such as "give me this as JSON", and the model attaches it to the reply as a card. Click the card to read the file next to the chat, or download it. The buttons above the file turn word wrap on or off, and switch a Markdown file between formatted text and its source. This works with text files, in models that support tool calling.

## Commands

Type `/` in the message box to see what is available:

| Command   | What it does                 |
| --------- | ---------------------------- |
| `/model`  | Change the model             |
| `/effort` | Change the reasoning effort  |
| `/view`   | Change the reasoning display |
| `/search` | Turn web search on or off    |
| `/new`    | Start a new chat             |
| `/copy`   | Copy the last reply          |
| `/rename` | Rename the chat              |
| `/export` | Save the chat to a file      |

Your saved prompts are in the same list. Add them in **Settings → Prompts**.

## Reasoning display

Choose how much of the model's work you see, in chats and with the Agent. Change it in **Settings → Appearance** or with `/view`:

| Mode         | What stays open                                             |
| ------------ | ----------------------------------------------------------- |
| **Normal**   | Nothing                                                     |
| **Thinking** | Thoughts                                                    |
| **Verbose**  | Thoughts, and the details of every search, file and command |

You can still open or fold a single step by clicking it.

## Private chats

Click the ghost icon at the top right of a chat to start a private chat. It is not saved, and it is gone when you close the app. Your provider still receives the messages.

## Projects

A project is a folder of chats that share instructions, text files and a default workspace. Create one with the **+** next to the projects in the sidebar. Add folders to it if you want the [Agent](agent.md) to work in them.

## Workspaces

A workspace is a saved setup: a model, system prompt, parameters, web search and images. Create one in **Settings → Workspaces**, or open a chat's settings and use **Save as workspace**.

## Long chats

Every model can only read a limited amount of text at once, called the context limit. When a chat gets longer than that, the oldest messages are left out of the request. They stay in your chat.

The app uses the limit your provider reports. Otherwise it uses the **Fallback context limit** from **Settings → Chats**.

## Import

**Settings → Chats → Import** reads chats exported from SimpleLLM (`.json`) and from SillyTavern (`.jsonl`).
