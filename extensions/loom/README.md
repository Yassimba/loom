# Loom skills

Gives your agent ready-made instructions for common tasks, such as reviewing code or finding a bug. Type @ in a message to pick one.

Turn on **Home folder skills** and **Home folder templates** in the settings of **Global** first. To use an agent prompt instead of a skill, type `/loom-`.

It also installs [Threads](https://github.com/dbachelder/pi-roam-threads) by Dan Bachelder once, as a plugin of its own. In the same way it installs [Pager](https://github.com/IsroilovA/pi-roam-pager) by IsroilovA. Remove one and it stays away.

## ADHD mode

Shapes your agent's answers for a reader with ADHD, with the rules of the [i-have-adhd](https://github.com/ayghri/i-have-adhd) skill. It is off until you turn it on. [Get answers shaped for ADHD](https://yassimba.github.io/loom/guides/pi-roam/#get-answers-shaped-for-adhd) has the steps.

- **A chat with several people:** everyone gets the same answers, and everyone who may write there can turn it on or off. Your setting for new chats counts only in chats where you write the first message.
- **The terminal client:** `/adhd` is there when you own the Pi Roam and it runs on the same computer.
- **Subagents** don't get the rules, because their answers are for your agent.

`adhd/` has its contract, words and server part. `web.tsx`, `worker.ts` and `tui.ts` hold nothing but ADHD mode.
