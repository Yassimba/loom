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
| An MCP server         | An entry in `.mcp.json` that uses `npx`, `uvx`, a command on PATH or a URL, never a file in this repo |
| A hook                | See [Hook](#hook)                                                                                     |
| An extension          | See [Extension](#extension)                                                                           |
| A role                | See [Role](#role)                                                                                     |
| Someone else's skill  | See [Someone else's skill](#someone-elses-skill)                                                      |
| Someone else's plugin | See [Someone else's plugin](#someone-elses-plugin)                                                    |

Skills, subagents and MCP servers need no other wiring. Every host finds them.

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
name. `extensions/loom/test/loom.test.ts` loads all of them together and needs
Node 26.

Every schema change to data Roam stores, even a new optional field or unreleased
data, raises its `version` and extends its `migrate`. Otherwise Roam refuses the
data, and only its log says so.

A Pi Roam plugin that uses an npm package lists it under `dependencies` in its own
`package.json`. Roam bundles it. If the build refuses the package, for example
because it uses `import.meta.url`, also list it under `chord.external` there, as
`automations` does. `extensions/loom/test/loom.test.ts` needs the package in `PACKAGES`.

To also offer an extension on its own in Pi, give it a `package.json` with a
name, a `version` and a `pi.extensions` entry, as `loom-mermaid` has. An
extension for Claude Code only needs no `package.json`: its marketplace entry
is how people get it.

## Release

Releases are made by [Changesets](https://changesets.dev). Never edit a
`version` or a `CHANGELOG.md` by hand.

1. With a change that users will notice, add a changeset and commit it with
   the change. `npx changeset` asks for the package, the bump and one line for
   users. It needs an interactive terminal, so an agent writes the file
   itself, as `.changeset/<any-name>.md`:

   ```md
   ---
   "@yassimba/loom": patch
   ---

   One line for users; it becomes the changelog entry.
   ```

   - The name is `@yassimba/loom` or the `name` in the extension's `package.json`. List
     several packages one per line.
   - `patch` is a fix, `minor` adds something, `major` makes users change
     something.
   - Refactors, tests and CI changes need no changeset.
   - `npx changeset status` shows what is pending.
2. The Release workflow keeps a pull request named "Version Packages" open. It
   holds the new versions and changelogs.
3. Merge that pull request to release. Each package gets a GitHub release, and
   each extension is published to npm.

OpenCode gets Loom from npm as `@yassimba/loom`. It cannot install from
GitHub: npm prepares a git package that has `workspaces` by running itself, and
inside OpenCode that starts `opencode`. When OpenCode needs a new file or
folder, add it to `files` in `package.json`. Pi installs Loom from GitHub, so
never tell people to install the npm package in Pi: its paths into
`node_modules` do not exist there.

The terminal client in `tui/` is `@yassimba/loom-tui` on npm. It is no
workspace, because Pi installs the dependencies of every workspace with Loom.
It has no version of its own: the Release workflow publishes it with the
version of `@yassimba/loom`, so its changesets name that package.

Do not rename `release.yml`: npm trusts the workflow by its file name.

## Role

A role is a group of skills for one kind of work. People install one role or
combine several. It is one entry in `.claude-plugin/marketplace.json` that
lists skills from `skills/`:

```json
{
  "name": "loom-dev",
  "source": "./",
  "strict": false,
  "description": "Loom for developers",
  "skills": ["./skills/cleanup", "./skills/no-comments"]
}
```

- Every skill is in `loom` automatically. Add it to a role only if that role
  needs it.
- A skill calls another skill by writing `/skill-name`. A role that lists one
  must list the other.
- Put a skill in one role only. People combine roles, and in Claude Code a
  skill that two roles list appears once for each.
- `loom-general` holds the skills that fit any kind of work. No other role
  repeats them; people add `loom-general` next to the roles they pick.
- Never add a `.claude-plugin/plugin.json`. At the repo root, roles stop
  loading in Claude Code. Anywhere else, the claude.ai sync skips every plugin
  at the repo root. Each plugin's manifest is its entry in
  `.claude-plugin/marketplace.json`, with `"strict": false`.

## Someone else's skill

Never write or paste it into `skills/` by hand. Install it with the skills CLI:

```bash
npx skills@1.9.0 add <owner>/<repo> --skill <name> -a openclaw --copy -y
```

This copies the skill to `skills/<name>/` and records its source in
`skills-lock.json`. Commit both.

- Keep `@1.9.0` and `-a openclaw --copy`. Together they make the CLI write to
  `skills/`; later versions write to `.agents/skills/`.
- If the skill needs a subagent from the same repo, list that file in
  `package.json`, then run the update:

  ```json
  "importedAgents": { "<skill>": ["<path in their repo>/<agent>.md"] }
  ```

- Update everything with `npm run update-skills`. It refreshes each skill and
  writes its agents to `agents/` from the same commit.
- Never run `npx skills update`. Run by an agent, it leaves `skills/` stale.
- Never edit an installed skill or agent. The next update overwrites it.

## Someone else's plugin

Never copy it in. Reference it at an exact version; Renovate updates it.
The exceptions are `extensions/loom-theme`, `extensions/cite` and `extensions/genui`, copies
we customize ourselves.

- **Pi, OpenCode:** add it to `dependencies` in `package.json`. For Pi, also
  copy the paths from the `pi` key of its own `package.json` into ours, with
  `./node_modules/<package>/` in front: extensions into `pi.extensions`,
  skills into `pi.skills`. Name the extension file, not its folder. Leave out
  skills that `skills/` already has.
- **Pi Roam:** it cannot take a plugin from `node_modules`, so
  `extensions/loom/community.ts` installs Threads as a plugin source of its own.
  It follows its repository, not an exact version, so people get its updates.
- **Claude Code, Copilot, Codex:** add an entry to
  `.claude-plugin/marketplace.json`. Keep `repo`, `ref`, `sha` in this order,
  or Renovate cannot find them:

  ```json
  {
    "name": "<name>",
    "source": {
      "source": "github",
      "repo": "<owner>/<repo>",
      "ref": "<tag>",
      "sha": "<commit>"
    }
  }
  ```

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

Every host loads this folder as it is. An edit applies on the next session.

```bash
npm install          # once
claude --plugin-dir . --plugin-dir extensions/<name>
pi install .         # `pi -e .` skips the subagents
copilot plugin marketplace add . && copilot plugin install loom@loom
codex plugin marketplace add . && codex plugin add loom@loom
```

The terminal client runs from `tui/bin/loom` after `npm ci` in `tui/`. Its
tests are the scripts in `tui/package.json`: `integration` and `installed`
start a Pi Roam of their own and need Node 26.15.1.

To try a role, use its name in place of `loom`, as in `loom-dev@loom`. In Pi
and OpenCode 2, type `/roles` instead: it lists the roles from
`.claude-plugin/marketplace.json`, and several can be on at once. `hosts/roles.ts`
holds the list for both. Pi shows it as a `SettingsList` to switch roles on and
off. OpenCode 2 has no multi-select dialog, so its select opens again after
each pick. Pi saves the choice in `loom-roles.json` in its config folder;
OpenCode 2 saves it in the plugin's storage.

OpenCode has two versions. `hosts/opencode.ts` serves both: version 1 calls
`server()`, version 2 calls `setup()`. Change both together. Version 2 loads
`hosts/opencode-tui.ts` for `/roles`. In `opencode.json`:

| Version | Everything              | Roles                                                |
| ------- | ----------------------- | ---------------------------------------------------- |
| 1       | `"plugin": ["<path>"]`  | `"plugin": [["<path>", { "roles": ["loom-dev"] }]]`  |
| 2       | `"plugins": ["<path>"]` | type `/roles`                                        |

## Docs

The site at <https://yassimba.github.io/loom/> is built by Zensical from
`docs/` and `zensical.toml`. The `docs` task builds it, and CI publishes it
when a change reaches `main` and the checks pass. `docs/index.md` includes `README.md`, so do not repeat the
README there. Preview it with `uvx zensical serve`.

`scripts/docs-reference.mjs` writes the pages in `docs/reference/` from the
skills, subagents, MCP servers and hooks. Git ignores that folder, and the
`docs` task runs the script first. A new page needs an entry under `nav` in
`zensical.toml`.

## Limits

- Codex gets skills and MCP servers only.
- A role limits skills only. It still gets every subagent, hook and MCP server.
- Copilot ignores roles and gets every skill.
- Claude Code and Codex install several roles side by side. Each role brings
  its own copy of the subagents and MCP servers, and a skill that two roles
  list appears once for each. Copilot keeps only the last role installed.
- Copilot runs hooks only in a trusted folder and extensions only with
  `--experimental`.
