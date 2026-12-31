# Roles

A role is a group of skills for one kind of work. Install roles when you do
not want every skill in Loom.

| Role            | For              |
| --------------- | ---------------- |
| `loom-general`  | Any kind of work |
| `loom-dev`      | Developers       |
| `loom-frontend` | Frontend work    |

No role includes another. For the skills of `loom-general` and `loom-dev`,
pick both.

A role limits only the skills. You still get every subagent, hook and MCP
server.

## Claude Code and Codex

Install each role you want in place of `loom`:

```bash
claude plugin install loom-general@loom
claude plugin install loom-dev@loom
```

```bash
codex plugin add loom-general@loom
codex plugin add loom-dev@loom
```

## Pi

Install Loom and type `/roles`. Press space to turn a role on or off, and
escape to save. With no role on, you get every skill.

## OpenCode 2

Install Loom and type `/roles`. Pick each role you want, then choose **Done**.
With no role ticked, you get every skill.

## OpenCode 1

Set the roles in `opencode.json`:

```json
{ "plugin": [["@yassimba/loom", { "roles": ["loom-dev"] }]] }
```

## Copilot

Copilot does not support roles. It always gets every skill.
