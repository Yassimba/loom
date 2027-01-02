# Loom

Skills, subagents, MCP servers, hooks and extensions that install in Claude Code,
Copilot, Codex, Pi and OpenCode from this one repo.

## Rules

1. **Everything exists once.** Do not copy a file to make it work in another
   host. If no host-native way exists, ask before you add machinery.
2. **Read the host's current documentation online before you change wiring.**
   These hosts change often.
3. **Never make a git worktree for this repo.** Work in this checkout, on a
   branch.

## Where things go

| To add                | Do this                                                                                               |
| --------------------- | ----------------------------------------------------------------------------------------------------- |
| A skill               | `skills/<name>/SKILL.md`, frontmatter `name` (the folder name) and `description`                      |
| A subagent            | `agents/<name>.md`, frontmatter `name` and `description` only; the body is the prompt                 |
| A prompt template     | `prompts/<name>.md`, frontmatter `description` and `argument-hint`; becomes `/<name>` in Pi and Pi Roam only |
| An MCP server         | An entry in `.mcp.json` that uses `npx`, `uvx`, a command on PATH or a URL, never a file in this repo |
| A hook                | See [Hook](#hook)                                                                                     |
| An extension          | See [Extension](#extension)                                                                           |
| A role                | See [`docs/contributing/roles.md`](docs/contributing/roles.md) |
| Someone else's skill  | Install it, never copy it: [`docs/contributing/imports.md`](docs/contributing/imports.md) |
| Someone else's plugin | Reference it at an exact version: [`docs/contributing/imports.md`](docs/contributing/imports.md) |

Skills, subagents, prompt templates and MCP servers need no other wiring. Every host finds them, except prompt templates.

## Hook

1. Write the logic as a script in `hooks/scripts/`.
2. Register it in `hooks/hooks.json` with the path
   `"${CLAUDE_PLUGIN_ROOT}/hooks/scripts/<file>"`.

To give the model context, print
`{"hookSpecificOutput": {"hookEventName": "<event>", "additionalContext": "<text>"}}`.
Claude Code replaces a context over 10,000 characters with a file path, so
keep each hook under that.

Pi and OpenCode run that file through `runHooks` in `hosts/hooks.ts`. They
ignore `matcher` and send nothing on stdin. `SessionStart` is connected in
both, and `SubagentStart` in Pi; for another event, call
`runHooks("<event>")` from the matching host event in `hosts/pi.ts` and
`hosts/opencode.ts`. Pi adds the context to the system prompt. OpenCode drops
it.

## Extension

An extension is code that changes the host itself: tools, prompt sections,
interface. It lives in `extensions/<name>/`.

| File                                   | Host        | Also register it in               |
| -------------------------------------- | ----------- | --------------------------------- |
| `src/`                                 | shared      |                                   |
| `pi.ts`                                | Pi          | nothing                           |
| `extension.mjs`                        | Copilot     | nothing                           |
| `opencode.ts`                          | OpenCode    | an import in `hosts/opencode.ts`  |
| `opencode-tui.ts`                      | OpenCode 2 interface | an import in `hosts/opencode-tui.ts` |
| `hooks/`                               | Claude Code | `.claude-plugin/marketplace.json` |
| `tui.ts`, beside `plugin.json`         | Loom's terminal client | nothing                        |
| `plugin.json` with `web.tsx`, `server.ts` or `worker.ts` | Pi Roam | `chord.plugins` in `package.json` |

Put the logic in `src/` with no host or npm imports, as plain `.mjs`, or as
`.ts` when the extension only targets hosts that load TypeScript (Pi, Claude
Code and OpenCode do). The host files only pass calls between the host and
`src/`.

Each folder in `chord.plugins` is a Pi Roam plugin of its own, which people turn
on or off. Its `plugin.json` has the name `yassimba.<name>`, and every name its
code makes starts with that. Never rename one: its stored data belongs to the
name. `extensions/loom/test/loom.test.ts` loads all of them together. Tests that
open Pi Roam need Node 26: an older Node skips them and still reports a pass.

Every schema change to data Roam stores, even a new optional field or unreleased
data, raises its `version` and extends its `migrate`. Otherwise Roam refuses the
data. `extensions/loom/test/stored.test.ts` checks the version against
`stored-formats.json` and adds new formats to that file: commit it, and never
edit it by hand.

A Pi Roam plugin that uses an npm package lists it under `dependencies` in its own
`package.json`. Roam bundles it. If the build refuses the package, for example
because it uses `import.meta.url`, also list it under `chord.external` there, as
`automations` does. `extensions/loom/test/loom.test.ts` needs the package in `PACKAGES`.

To also offer an extension on its own in Pi, give it a `package.json` with a
name, a `version` and a `pi.extensions` entry, as `loom-mermaid` has. An
extension for Claude Code only needs no `package.json`: its marketplace entry
is how people get it.

## Release

With a change that users will notice, add a changeset and commit it with the
change: [`docs/contributing/release.md`](docs/contributing/release.md) has the
format. Never edit a `version` or a `CHANGELOG.md` by hand. Read that page too
before you touch `release.yml`, `files` in `package.json` or anything about npm.

## Tasks

Turborepo runs the tasks and skips the ones whose files did not change.
`npm run check` runs all of them, and so does CI.

| Task   | Runs                                                                  |
| ------ | --------------------------------------------------------------------- |
| `lint` | Biome over our own code. `npm run format` fixes what it can.          |
| `test` | The repo's checks, and the `test` script of every extension           |
| `docs` | Builds the site into `site/`; needs `uvx`                             |

`npm run scan` runs SkillSpector over every skill and needs `uvx`. It is slow,
so it is not part of `check`: the Scan workflow runs it every Monday, and a
failed run is the warning to look at. Run it yourself after adding a skill.

Each folder in `extensions/` is an npm workspace. To give an extension its own
tests, add a `test` script to its `package.json`; nothing else needs wiring.

## Try a change

Every host loads this folder as it is. An edit applies on the next session. Run
`npm install` once. Read
[`docs/contributing/hosts.md`](docs/contributing/hosts.md) before you try a
change in a host, change `hosts/` or run `tui/`: it has the commands, how roles
load and what each host cannot do.

## Docs

The site at <https://yassimba.github.io/loom/> is built by Zensical from
`docs/` and `zensical.toml`. The `docs` task builds it, and CI publishes it
when a change reaches `main` and the checks pass. `docs/index.md` includes `README.md`, so do not repeat the
README there. Preview it with `uvx zensical serve`.

`scripts/docs-reference.mjs` writes the pages in `docs/reference/` from the
skills, subagents, MCP servers and hooks. Git ignores that folder, and the
`docs` task runs the script first. A new page needs an entry under `nav` in
`zensical.toml`.
