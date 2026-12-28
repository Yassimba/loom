# How to add your own skill

Add a skill to your own copy of Loom, and every agent that Loom supports gets it. You wire nothing else.

Before you start, you need a fork of [Yassimba/loom](https://github.com/Yassimba/loom) on your machine, and Node.js with `npm`.

## Write the skill

1. Install the tools once:

	```bash
	npm install
	```

2. Make a folder in `skills/` with the name of the skill, and a `SKILL.md` in it:

	```bash
	mkdir skills/standup
	```

3. Start `skills/standup/SKILL.md` with the name and a description. The name must match the folder.

	```markdown
	---
	name: standup
	description: Summarize yesterday's commits as a standup update. Use when the user asks for a standup.
	---

	List the commits of the last working day and group them by feature.
	```

	The agent reads the description to decide when to start the skill by itself. Everything under the second `---` is the instruction it follows.

4. If only you should start the skill, add this line between the two `---` lines:

	```yaml
	disable-model-invocation: true
	```

The `writing-for-agents` skill helps with the wording. Type `/writing-for-agents` and say what the skill must do.

## Try it

Start your agent with your copy of Loom. An edit applies on the next session.

**Claude Code**

```bash
claude --plugin-dir .
```

**Pi**

```bash
pi install .
```

Type `/standup` and check that the agent follows your instructions.

## Check it

Run the checks that the pull request will run:

```bash
npm run check
```

The check fails when the `name` does not match the folder, or when the description is missing.

## Put it in a role

Every skill is in `loom` automatically. If a [role](../roles.md) needs the skill, list its folder under the role's `skills` in `.claude-plugin/marketplace.json`.

A skill belongs in one role at most. If your skill calls another skill, the role must list both.

## Add someone else's skill

If the skill already exists in another repository, install it instead of copying it. Loom then records where the skill came from and can update it.

```bash
npx skills@1.9.0 add <owner>/<repo> --skill <name> -a openclaw --copy -y
```

Commit the new folder together with `skills-lock.json`. Leave an installed skill as it is, because the next update overwrites your edits.

[`AGENTS.md`](https://github.com/Yassimba/loom/blob/main/AGENTS.md) has the rules for the other parts: subagents, MCP servers, hooks and extensions.
