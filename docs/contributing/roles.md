# Add a role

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
