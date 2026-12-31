# Try a change in each host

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

## Limits

- Codex gets skills and MCP servers only.
- A role limits skills only. It still gets every subagent, hook and MCP server.
- Copilot ignores roles and gets every skill.
- Claude Code and Codex install several roles side by side. Each role brings
  its own copy of the subagents and MCP servers, and a skill that two roles
  list appears once for each. Copilot keeps only the last role installed.
- Copilot runs hooks only in a trusted folder and extensions only with
  `--experimental`.
