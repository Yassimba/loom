# Inbox tags and notifications

When someone tags you with @, the message goes to your Inbox. You also get notifications of new Inbox items and
finished agents.

## Tags

A session with a tag gets a highlight and an @ in the sidebar, and comes first in Threads. A closed folder with such a
session is highlighted too. To clear the tag, open the session or press Done in the Inbox.

Capitals don't matter: a typed `@anna` becomes a mention of Anna. A first name alone
works if nobody else in the session has it.

To hand a tagged session to an agent, type `@` in another session. Tagged sessions come first, in yellow. The agent gets
the session and the start of the message that tagged you.

You also get tags from sessions that other people share with you. This needs **Search and shared sessions** here, and
this plugin on their Pi.

## Notifications

You get one for each new Inbox item, such as a question or a tag. While you look at a session, you only hear of its tags.

- **On the computer Pi runs on**, its owner gets them without a browser. They are on at first.
- **On your phone and other computers**, open Pi in a browser and turn them on in your settings, under
  **Notifications**. They also come when that page is closed.

To hear when an agent is done or failed, press the bell beside **Send**. It works for one answer, and waits for the
agent's subagents. You hear nothing when you stop the agent yourself.

To mute a chat or project, use its ⋯ menu or Cmd+K. You can unmute one chat of a muted project. You still hear of tags.
**Pause notifications…** in Cmd+K silences everything for a while.

On the computer Pi runs on, a click on a notification does not open Pi yet. A Mac shows them as Script Editor, Windows as
PowerShell. Linux needs `notify-send` (`libnotify-bin` on Debian and Ubuntu).

[Get notifications](https://yassimba.github.io/loom/guides/pi-roam/#get-notifications) has the steps for each device.

Parts of `notifications/` follow other people's work: see `notifications/THIRD_PARTY_NOTICES.md`.
