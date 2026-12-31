# Agent

The Agent works on tasks in a folder. It can read, search and edit files, run commands and use the web.

![The Agent fixed a bug and shows the changed lines next to the chat](images/agent.webp)

## Start

1. Choose **Agent** in the sidebar. If it is not there, turn it on in **Settings → Plugins**.
2. Pick a folder or a project. Without one, the Agent works in a temporary folder that is deleted with the chat.
3. Describe what you want.

Type `@` to mention a file and `/` to use a skill. `/init` writes an `AGENTS.md` file that describes your project for the Agent, and `/commit` commits your changes.

## Follow the work

The Agent splits each task into steps and checks them off as it goes. The list stays above the message box. Click it to open or close it.

## Permissions

Choose how much the Agent may do on its own:

| Mode       | What happens                                                                                                |
| ---------- | ----------------------------------------------------------------------------------------------------------- |
| **Auto**   | Edits files and runs normal commands by itself. Asks before risky commands and anything outside the folder. |
| **Manual** | Asks before every edit and before commands that can change something.                                       |
| **Plan**   | Only looks around and proposes a plan. Changes nothing.                                                     |

New chats start in **Auto**. Change that on the Agent's page in **Settings → Plugins**.

These checks look at the text of a command, not at what a script does once it runs. The Agent is not in a sandbox, so use **Manual** when you are not sure.

## Review and undo

The status panel shows the changed files. It hides when the chat gets too narrow, and the button at the top right shows it again. Open the diff to see each change, drag its left edge to resize it (double-click to reset), and comment on lines to send feedback to the Agent. You can revert the files a reply changed. Effects of commands outside the chat's folders cannot be undone.

Checkpoints need [Git](https://git-scm.com/) to be installed. They are kept apart from your project's own repository.

## Long tasks

The Agent works until the task is done or you stop it. If it keeps repeating the same steps, it stops and asks you, even in **Auto**.

When a chat gets long, the Agent summarizes it and carries on. Use `/compact` to do it right away, or change **Auto compact** in the chat's settings.

## Instructions and skills

The Agent follows an `AGENTS.md` or `CLAUDE.md` file in your folder. It also finds skills in `.agents/skills` and `.claude/skills`, both in your folder and in your home folder.

## More tools

The Agent can also use the tools of [MCP servers](mcp.md).
