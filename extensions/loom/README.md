# Loom skills

Gives your agent instructions for common tasks, such as reviewing code or finding a bug.

1. In the settings of **Global**, turn on **Home folder skills** and **Home folder templates**.
2. Type `/` at the start of a message and pick a skill. Elsewhere in a message, type `@`. For an agent prompt, type `/loom-`.

Loom also installs [Threads](https://github.com/dbachelder/pi-roam-threads) by Dan Bachelder as its own plugin. If you
remove it, Loom does not install it again.

## ADHD mode

Shapes your agent's answers for a reader with ADHD, with the rules of the [i-have-adhd](https://github.com/ayghri/i-have-adhd) skill. It is off until you [turn it on](https://yassimba.github.io/loom/guides/pi-roam/#get-answers-shaped-for-adhd).

- **A chat with several people:** everyone gets the same answers, and everyone who can write there can turn it on or off. Your setting for new chats counts only when you write the first message.
- **The terminal client:** `/adhd` works only if you own the Pi Roam and it runs on the same computer.
- **Subagents** don't get the rules, because their answers are for your agent.
