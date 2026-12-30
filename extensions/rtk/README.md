# RTK

Shortens the output of your agent's commands in Pi Roam with
[rtk](https://github.com/rtk-ai/rtk), so that a chat uses fewer tokens. For
example, `git status` runs as `rtk git status`.

Install rtk 0.23 or later on each machine your agent works on, for example with
`brew install rtk`. Without rtk, or for a command that rtk does not know, the
command runs as it is.

- The chat shows the command as your agent wrote it.
- Your agent can put `RTK_DISABLED=1` before a command to get the whole output.
- Scripts of the agent that call `bash` always get the whole output, because
  they often parse it.
- The `read` tool does not change.
- A plugin that approves or blocks commands may see the longer command that asks
  rtk first. A rule such as `deny rm *` can then miss, so test such a plugin
  together with this one.
- rtk's deny rules block nothing here: a command they match runs as it is.

`rtk gain` shows how much you saved. To stop, turn the plugin off in Pi Roam's
settings.
