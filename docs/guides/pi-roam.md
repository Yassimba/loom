# How to use Loom in Pi Roam

Pi Roam is an app where people and agents work together in sessions. Loom adds
skills, agent prompts, a second chat, and a button that adds folders.

## Install it

In **Plugins**, select **Install** and paste `git:github.com/Yassimba/loom`.
Or use the Pi Roam CLI:

```bash
pi-roam plugin install git:github.com/Yassimba/loom
```

Then turn on home folder skills and prompt templates in Roam.

## Start a skill

Type `@` and pick a skill.

To use the instructions of a Loom subagent, type `/loom-` and pick one. Roam
inserts them into the current chat as a prompt and starts no subagent.

Loom's hooks, MCP servers and CLI extensions do not work in Pi Roam.

## Know what Loom changes

While enabled, Loom links its skills and prompts into `~/.config/pi/skills/loom`
and `~/.config/pi/prompts/loom-*.md` on the server machine. Other sessions
and apps that read those folders can see them too. Disable or remove Loom
in Plugins to remove the links. Remote machines do not get these files.

While enabled, Loom also sends Claude subscription requests through
[`@gotgenes/pi-anthropic-auth`](https://github.com/gotgenes/pi-anthropic-auth),
so they bill to the plan, not to extra usage. Roam still handles sign-in.

## Open a second chat

**Split chat** opens a second chat in the same session view. Press
`Ctrl+Space` then `"` to open it below, or `Ctrl+Space` then `%` to open it on
the right. Both are also in the command menu. Zooming a pane hides the sidebar
and title bar.

The new pane starts a new session, or opens an existing one:

- Pick a session from the list below the message box. It shows the named
  sessions of the same project, the newest first.
- Drag any session from the sidebar onto the pane. If a chat is already open
  there, drop it on **Open here** at the top to replace that chat. Dropped
  lower down, it becomes a mention in your message.

## Group your sessions

Loom works well with
[Threads](https://github.com/dbachelder/pi-roam-threads) by Dan Bachelder,
which groups the sidebar's sessions by what they need from you. It is a
separate plugin, so install it too if you want it:

```bash
pi-roam plugin install git:github.com/dbachelder/pi-roam-threads
```

## Use Pi Roam in the terminal

The Loom terminal client is a separate install. It needs Pi Roam running on
the same computer:

```bash
npm install -g @yassimba/loom-tui
loom login
```

Then `loom` starts a session and `loom -r` picks an existing one. On Windows
and Linux, [install Pi Roam itself first](https://github.com/Yassimba/loom/blob/main/tui/README.md#install).

## Add another folder

[How to work in more than one folder](add-folders.md) has the steps.
