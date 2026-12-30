---
name: commit
description: Commit the current changes as conventional commits, split into grouped commits when there are many. Use when the user asks to commit.
---

# Commit

## Message format

`type(module): short message`

- `type`: `feat`, `fix`, `refactor`, `perf`, `docs`, `test`, `style`, `build`, `ci` or `chore`.
- `module`: the area changed, lowercase, one word where possible. Reuse the scopes already in `git log --oneline -20`.
- `short message`: imperative, lowercase, no trailing period. Keep the whole line under about 70 characters.
- Subject line only. Add a body only when the user asks for one.
- Never add attribution, such as a `Co-Authored-By` trailer or a "Generated with" line.

If the project instructions define another format, use that one.

## Steps

1. Run `git status`, `git diff`, `git diff --staged` and `git log --oneline -20`. Read the untracked files that will be committed. With several project folders, treat each repository on its own.
2. Group the changes. One logical change is one commit. Split many changes by feature or module, not by file type. Tests go with the code they test, and lockfiles with the manifest change that caused them.
3. Order the commits so that each one works without the later ones where practical.
4. For each group, stage explicit paths with `git add <paths>`, then commit. Never use `git add -A`, `git add .` or interactive commands.
5. Run `git status` and `git log --oneline -5` to check that nothing was left behind, then list the commits.

## Rules

- Never stage secrets or local files, such as `.env`, credentials or keys. Tell the user about them.
- Stay on the current branch.
- Never push, amend or rebase unless the user asks.
- Never skip hooks with `--no-verify`. If a hook fails, fix the cause and commit again.
- If the user named some of the changes, commit only those.
