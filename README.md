# Loom

Loom adds skills to your AI coding agent, such as Claude Code. A skill is a set
of instructions for one kind of task, such as reviewing code.

## Install

Follow the steps for your agent. Run the commands in a terminal.

**Claude Code**

```bash
claude plugin marketplace add Yassimba/loom
claude plugin install loom@loom
```

**GitHub Copilot CLI**

```bash
copilot plugin marketplace add Yassimba/loom
copilot plugin install loom@loom
```

**Codex**

```bash
codex plugin marketplace add Yassimba/loom
codex plugin add loom@loom
```

**Pi**

```bash
pi install git:github.com/Yassimba/loom
```

**Pi Roam**

In Roam, open **Plugins → Add plugin** and paste this source:

```text
git:github.com/Yassimba/loom
```

Click **Look up**, then **Install**. In the settings of **Global**, turn on
**Home folder skills** and **Home folder templates**.

**Pi Roam in your terminal**

[Install `loom`](https://github.com/Yassimba/loom/blob/main/tui/README.md#install),
a separate program, to chat with your Pi Roam agents in a terminal.

**OpenCode**

```bash
opencode plugin add @yassimba/loom
```

On OpenCode 1, leave out `add`.

## Use a skill

Start a new session. Type the name of a skill, then your request:

```text
/explain-simply what a git branch is
```

In Pi, type `/skill:explain-simply`. In Codex, type `$explain-simply`. In Pi
Roam, type `@explain-simply`.

| You want to                    | Skill                |
| ------------------------------ | -------------------- |
| Understand a new topic         | `/explain-simply`    |
| Understand how some code works | `/explain-code-flow` |
| Find the cause of a bug        | `/diagnosing-bugs`   |
| Tidy up code that works        | `/cleanup`           |
| Get your changes reviewed      | `/code-review`       |

[See every skill](https://yassimba.github.io/loom/reference/skills/).

## Build a feature

Run `/setup-loom` once in your project. Then use these skills in order:

```mermaid
flowchart TD
    A["/grill-with-docs<br/>Answer questions about your idea"] --> B["/to-spec<br/>Write down what to build"]
    B --> C["/to-tickets<br/>Split it into small tasks"]
    C --> D["/implement<br/>Build one task"]
    D --> E["/commit<br/>Save it in git"]
    E -->|next task| D
    E -->|all done| F["/release<br/>Open a pull request"]
```

The [tutorial](https://yassimba.github.io/loom/tutorial/) takes you through it
step by step.

## More

- [Documentation](https://yassimba.github.io/loom/)
- [Add your own skill](https://yassimba.github.io/loom/guides/add-a-skill/)
- [Authors of the skills from other repos](https://github.com/Yassimba/loom/blob/main/skills-lock.json)
- [License](https://github.com/Yassimba/loom/blob/main/LICENSE)
