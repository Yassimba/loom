# RTK

Shortens the output of your agent's commands in Pi Roam with
[rtk](https://github.com/rtk-ai/rtk), to use fewer tokens. For example,
`git status` runs as `rtk git status`.

Install rtk 0.23 or later on each machine your agent works on, for example with
`brew install rtk`. A command runs unchanged when rtk is missing or does not
know it.

- The chat shows the command as your agent wrote it.
- To get the whole output, your agent can put `RTK_DISABLED=1` before a command.
- When a script of the agent calls `bash`, it always gets the whole output.
- The `read` tool does not change.

**Do you use a plugin that approves or blocks commands?** Test it together with
this one. It may see a longer command that asks rtk first, so a rule such as
`deny rm *` can miss. rtk's own deny rules block nothing here.

`rtk gain` shows how much you saved. To stop, turn the plugin off in Pi Roam's
settings.
