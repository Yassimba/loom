# Extras and updates

## Update Loom

**Claude Code**

```bash
claude plugin marketplace update loom
claude plugin update loom@loom
```

**Pi**

```bash
pi update
```

## Diagrams in the terminal

[loom-mermaid](https://github.com/Yassimba/loom/tree/main/extensions/loom-mermaid)
draws the diagrams in a reply in your terminal. The agent writes them in
Mermaid, a way to describe a diagram as text.

```
┌─────┐    ┌─────┐    ╔═══════╗
│ Old ├───▶│ New ├───▶║ Ship? ║
└─────┘    └─────┘    ╚═══════╝
```

**Claude Code**

```bash
claude plugin install loom-mermaid@loom
```

**Pi** gets it with Loom. Turn off Pi's own drawing first: set
`markdown.mermaid` to `"off"` in `~/.pi/agent/settings.json`, then run
`/reload`.

**OpenCode 2** gets it with Loom.

To get only the diagrams, without the rest of Loom:

```bash
pi install npm:@yassimba/pi-loom-mermaid
opencode plugin add @yassimba/pi-loom-mermaid
```

### How it differs from Pi's own drawing

|                                                            Pi built-in                                                             |                                              loom-mermaid                                              |
| :--------------------------------------------------------------------------------------------------------------------------------: | :----------------------------------------------------------------------------------------------------: |
| ![Pi's own drawing: gray boxes, lines between neighbors, and four lines stacked around the outside](assets/mermaid-pi-builtin.png) | ![The loom-mermaid drawing: colored borders and short lines between the boxes](assets/mermaid-loom.png) |
|                                         Lines pass through boxes and run around the outside                                          |                                  Short lines between the boxes, in color                                  |

## Logo and update notice

`loom-banner` shows the Loom logo when a session starts.

**Claude Code**

```bash
claude plugin install loom-banner@loom
```

In Claude Code it also tells you when Loom has an update. To update
automatically instead, type `/plugin`, open the Marketplaces tab and turn on
auto-update for `loom`.

**Pi** gets it with Loom.

## Skills that are always on

In Claude Code and Pi, Loom loads four skills at the start of every session:

| Skill                                                    | What it does                                                |
| -------------------------------------------------------- | ----------------------------------------------------------- |
| [`ponytail`](https://github.com/DietrichGebert/ponytail) | Keeps the agent to the smallest change that solves the task |
| [`i-have-adhd`](https://github.com/ayghri/i-have-adhd)   | Short replies that start with the action                    |
| `commit`                                                 | Rules for commit messages and for splitting commits         |
| `write-simply`                                           | Plain words in docs, messages and interface text            |

To turn one of the first two off for the session, say "stop ponytail" or "stop
adhd mode".

Subagents get all of them except `i-have-adhd`, because people do not read
their replies. `pi -p` and JSON mode count as a subagent.

In the other agents, start a skill by name, for example `/ponytail`.

## Fast Mode in Pi

[pi-fast](https://github.com/Yassimba/loom/tree/main/extensions/pi-fast) adds
`/fast` to Pi. It asks OpenAI, Codex and xAI to answer you first, which may
cost more. While it is on, the status line shows `fast`.

Pi gets it with Loom. To install it on its own:

```bash
pi install npm:@yassimba/pi-fast
```

## Pi packages from other authors

In Pi, Loom also installs these packages:

| Package                                                                        | What it adds                                                      |
| ------------------------------------------------------------------------------ | ----------------------------------------------------------------- |
| [`@tintinweb/pi-subagents`](https://github.com/tintinweb/pi-subagents)         | Subagents that run in the background                              |
| [`pi-web-access`](https://github.com/nicobailon/pi-web-access)                 | Web search, and reading web pages, PDFs and GitHub                |
| [`@ff-labs/pi-fff`](https://github.com/dmtrKovalenko/fff)                      | Fast search for files and their contents                          |
| [`pi-rewind-hook`](https://github.com/nicobailon/pi-rewind-hook)               | Restores files when you go back to an earlier message             |
| [`pi-autoresearch`](https://github.com/davebcn87/pi-autoresearch)              | `/autoresearch`: change, measure, keep or revert, repeat          |
| [`@gotgenes/pi-anthropic-auth`](https://github.com/gotgenes/pi-anthropic-auth) | Bills a Claude subscription login to the plan, not to extra usage |

Pi Roam gets only `pi-web-access`, through the **Web search** plugin. It needs
Node 22.19 or newer. To stop it, turn off that plugin, then remove the MCP server
**web** from **Global**.
