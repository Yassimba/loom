# How to add your own skill

Add a skill to your own copy of Loom, and every agent that Loom supports gets it.

You need a fork of [Yassimba/loom](https://github.com/Yassimba/loom) on your machine, and Node.js with `npm`.

## Write the skill

1. Install the tools once:

	```bash
	npm install
	```

2. Make a folder with the name of the skill:

	```bash
	mkdir skills/standup
	```

3. Write `skills/standup/SKILL.md`. The `name` must match the folder.

	```markdown
	---
	name: standup
	description: Summarize yesterday's commits as a standup update. Use when the user asks for a standup.
	---

	List the commits of the last working day and group them by feature.
	```

	The agent reads the description to decide when to start the skill by itself. The text under the second `---` is what it then does.

4. If only you should start the skill, add this line between the two `---` lines:

	```yaml
	disable-model-invocation: true
	```

For help with the wording, type `/writing-for-agents` and say what the skill must do.

## Try it

Start your agent with your copy of Loom. After an edit, start a new session.

**Claude Code**

```bash
claude --plugin-dir .
```

**Pi**

```bash
pi install .
```

Type `/standup`, or `/skill:standup` in Pi, and check that the agent follows your instructions.

## Check it

Run the same checks as the pull request:

```bash
npm run check
```

## Put it in a role

Every skill is in `loom` automatically. If a [role](../roles.md) needs yours too, add its folder to that role's `skills` in `.claude-plugin/marketplace.json`. Put a skill in one role at most.

If your skill calls another skill, the role must list both.

## Add someone else's skill

Install the skill instead of copying it, so that Loom can update it later:

```bash
npx skills@1.9.0 add <owner>/<repo> --skill <name> -a openclaw --copy -y
```

Commit the new folder together with `skills-lock.json`. Do not edit an installed skill, because the next update overwrites your edits.

To add a subagent, MCP server, hook or extension, follow [`AGENTS.md`](https://github.com/Yassimba/loom/blob/main/AGENTS.md).
