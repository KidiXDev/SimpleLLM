---
name: init
description: Learn the project and write its AGENTS.md
disable-model-invocation: true
---

# Init

Write an `AGENTS.md` that lets an agent work well in this project from its first message. With several project folders, do this for each one. Follow anything else the user wrote after `/init`.

## 1. Look

List the folder and decide which case it is:

- **Existing project**: it has source code. Go to step 2.
- **Empty project**: it has no source code, only things like a README, a license or git files. Go to step 3.

## 2. Existing project: learn it

Find out by reading, and do not ask what the files can tell you:

- Package manifests, lockfiles and task runners, for the language, framework, package manager and commands
- README, docs and CI configuration, for how it is built, tested and released
- Formatter, linter and type checker configuration
- Entry points and the main folders, for the architecture
- A few typical source files and tests, for naming, structure and patterns
- Existing rules: `AGENTS.md`, `CLAUDE.md`, `.cursor/rules`, `.github/copilot-instructions.md`

Then go to step 4.

## 3. Empty project: ask first

Do not create any file yet. Reply with these questions and stop, so that the user can answer:

1. What is this project for, and who will use it?
2. Which language, framework and tools should it use? Suggest a fitting choice if the README hints at one.
3. Are there rules to follow, such as code style, testing or deployment?

When the user has answered, go to step 4. Do not scaffold the project unless they ask for it.

## 4. Write AGENTS.md

- Start with one or two sentences on what the project is.
- List the exact commands to install, run, build, check and test, including how to run a single test. Only list commands that exist.
- Describe the architecture that takes several files to understand. Leave out what a file listing shows.
- State the conventions and pitfalls that are specific to this project.
- Leave out generic advice, guesses and secrets. Aim for less than 100 lines.
- If `AGENTS.md` exists, improve it and keep what is still right. If only `CLAUDE.md` exists, carry its rules over, because `AGENTS.md` is used instead of it.

Finish with a short summary of what you wrote and anything you could not find out.
