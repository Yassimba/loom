# About one repo for five agents

Loom installs in Claude Code, GitHub Copilot CLI, Codex, Pi and OpenCode from the same files. Why is it built that way, and what does that cost?

## Everything exists once

Each agent has its own format for add-ons. With one package for each agent, every skill would exist five times, and a fix in one copy would miss the others.

Loom keeps each skill, subagent, MCP server and hook in one place. Where an agent needs another format, a small adapter translates the same files.

```mermaid
flowchart LR
    F[One set of files: skills, subagents, MCP servers, hooks]
    F --> MP[marketplace.json]
    F --> PI[hosts/pi.ts]
    F --> OC[hosts/opencode.ts]
    MP --> CC[Claude Code, Copilot, Codex]
    PI --> P[Pi]
    OC --> O[OpenCode]
```

Claude Code, Copilot and Codex share a plugin format, so they read the files themselves through `.claude-plugin/marketplace.json`. Pi and OpenCode do not, so each loads an adapter from `hosts/`.

## Hooks run through one script

A hook is a script that runs by itself at a set moment. Loom lists its hooks in `hooks/hooks.json`. Claude Code and Copilot run that list themselves. Pi and OpenCode run it through `hosts/hooks.ts`.

At the start of a session, the hooks print the text of the [skills that are always on](extras.md#skills-that-are-always-on). The agent takes that text as instructions.

## Skills from other people stay theirs

Many skills in Loom come from other authors. `skills-lock.json` records where each one came from. Nobody edits them in Loom, so an update can replace them without losing work.

When Loom needs a skill to behave differently, it keeps its own version instead. The [skills reference](reference/skills.md) shows where each skill comes from.

## What works where

|             | Claude Code | Copilot | Codex | Pi  | Pi Roam | OpenCode |
| ----------- | :---------: | :-----: | :---: | :-: | :-----: | :------: |
| Skills      |      ✓      |    ✓    |   ✓   |  ✓  |    ✓    |    ✓     |
| MCP servers |      ✓      |    ✓    |   ✓   |  ✓  |         |    ✓     |
| Subagents   |      ✓      |    ✓    |       |  ✓  |         |    ✓     |
| Hooks       |      ✓      |    ✓    |       |  ✓  |         |    ✓     |
| Extensions  |      ✓      |    ✓    |       |  ✓  |    ✓    |    ✓     |

## What the choice costs

One set of files cannot use everything that each agent offers:

- **Copilot** ignores [roles](roles.md) and gets every skill. It runs hooks only in a folder you trust, and extensions only with `--experimental`.
- **OpenCode** runs the hooks but drops the text they print, so no skill is always on there.
- **Two roles side by side** in Claude Code or Codex each bring their own copy of the subagents and the MCP servers.

In my opinion the cost is worth paying, because a fix to a skill reaches all five agents at once.
