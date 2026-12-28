# Roles

A role is a group of skills for one kind of work. Install roles when you do
not want every skill that `loom` brings.

| Role            | For              |
| --------------- | ---------------- |
| `loom-general`  | Any kind of work |
| `loom-dev`      | Developers       |
| `loom-frontend` | Frontend work    |

No role includes another. `loom-dev` alone does not bring the `loom-general`
skills, so install both if you want both.

A role only limits skills. You still get every subagent, hook and MCP server.

## Claude Code and Codex

Use a role's name in place of `loom`, once for each role you want:

```bash
claude plugin install loom-general@loom
claude plugin install loom-dev@loom
```

```bash
codex plugin add loom-general@loom
codex plugin add loom-dev@loom
```

## Pi

Install Loom and type `/roles`. Switch roles on or off with space, and close
the list with escape. The skills reload right away. With no role on, you get
every skill.

## OpenCode 2

Install Loom and type `/roles`. Pick a role to tick it, then choose Done. With
no role ticked, you get every skill.

## OpenCode 1

OpenCode 1 has no `/roles`. Set the roles in `opencode.json`:

```json
{ "plugin": [["@yassimba/loom", { "roles": ["loom-dev"] }]] }
```

## Copilot

Copilot does not support roles. It always gets every skill.
