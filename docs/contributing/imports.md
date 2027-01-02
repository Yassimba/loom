# Add someone else's skill or plugin

## Skill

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

## Plugin

Never copy it in. Reference it at an exact version; Renovate updates it.
The exceptions are `extensions/loom-theme`, `extensions/annotate-anything` and `extensions/genui`, copies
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
