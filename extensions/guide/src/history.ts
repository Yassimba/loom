import type { Release } from "./changelog.ts";

/**
 * Every version since Loom works in Pi, the newest first, in words for a beginner. Changesets writes `CHANGELOG.md`, so its old
 * entries can't be shortened there. Add nothing here: versions after these come from `CHANGELOG.md`.
 */
export const HISTORY: readonly Release[] = [
  { version: "3.21.2", changes: ["The meter under the message box counts up to the limit you set for long chats."] },
  { version: "3.21.1", changes: ["Chats that others share with you no longer show a false warning about the model."] },
  {
    version: "3.21.0",
    changes: [
      "See how busy your computer is. Point at the three small bars under the message box.",
      "See the pictures that Pi looked at, right in the chat.",
      "Use **Cite** to comment on a picture, a chart or a whole answer.",
      "Type `/` at the start of a message to pick ready-made instructions for Pi.",
      "**Beads** shows which chats work on a task, and which tasks need you. It replaces **Agent Graph**.",
      "Get short answers in steps in every new chat. Press `Cmd+K` (`Ctrl+K` on Windows and Linux) and choose **Always use ADHD mode**.",
      "Pi can explain something step by step in a card.",
      "Your computer has less work to do while Pi writes.",
    ],
  },
  {
    version: "3.20.0",
    changes: [
      "Pi has a calmer look. If you want the old one back, turn off **Loom theme** under **Plugins**.",
      "Pi can answer with something you can use, like a form, a chart or a checklist.",
      "Select text in a chat and press **Cite** to comment on it.",
      "Press the brain next to **Send** to get short answers in steps.",
      "Press the bell next to **Send** to hear when Pi is done.",
      "Pick a model under the message box, and star the ones you like.",
      "Keep a list of tasks in **Beads**. Press **Start** to open a chat that works on one.",
      "Ask Pi what it changed in your code, and it shows you in the chat.",
      "Swipe a chat in the sidebar to archive it.",
      "Pi is easier to use on a phone.",
      "Chats cost less if you install `rtk`, because Pi reads less text.",
      "Pi can count your lines of code if you install `tokei`.",
    ],
  },
  {
    version: "3.19.0",
    changes: [
      "Drag a chat that someone shares with you onto a whiteboard to see how it's going.",
      "On a whiteboard, your own chats are blue. Everyone else has their own color.",
    ],
  },
  {
    version: "3.18.0",
    changes: [
      "Chats where someone tagged you stand out in the sidebar.",
      "Type `@` and pick one of those chats to show Pi the message that tagged you.",
      "**Pipelines** only shows the projects you added to Pi. To connect it to GitHub or GitLab, paste a token in the page.",
    ],
  },
  {
    version: "3.17.0",
    changes: [
      "Pi can suggest a chat for each item on a whiteboard. You start it with one press.",
      "A whiteboard stays where you left it when you switch chats.",
    ],
  },
  {
    version: "3.16.0",
    changes: [
      "See the builds of your GitHub and GitLab projects in **Pipelines**. Pi can fix one that failed.",
      "Make and change automations yourself on their page.",
      "Type `/watch` to have Pi watch something, like failed builds, and work on what's new.",
      "Type `/release` to have Pi follow your pull request until it's merged.",
    ],
  },
  {
    version: "3.15.0",
    changes: ["Get a notification when something new is in your Inbox. Turn it on under **Notifications** in your settings."],
  },
  {
    version: "3.14.0",
    changes: ["Draw on a **Whiteboard** together with other people and Pi.", "Drag a chat onto the whiteboard to see what Pi is doing in it."],
  },
  { version: "3.13.0", changes: ["Keep a chat to yourself. Right-click it and choose **Make private**.", "The sidebar is calmer."] },
  {
    version: "3.12.0",
    changes: [
      "Ask Pi to do something every day, or at a set time.",
      "See in the sidebar how much of your AI plan you have used.",
      "Chats that others share with you open about three times as fast.",
    ],
  },
  { version: "3.11.1", changes: ["Pi finds more when you ask about an older chat."] },
  { version: "3.11.0", changes: ["Ask Pi what you decided in an older chat.", "Everyone who shares chats with you has their own folder in the sidebar."] },
  { version: "3.10.0", changes: ["Only Loom's app for the terminal changed."] },
  { version: "3.9.0", changes: ["The sidebar groups your chats by what they need from you."] },
  {
    version: "3.8.0",
    changes: [
      "Turn each part of Loom on or off under **Plugins**.",
      "Read and write in chats that other people share with you.",
      "Have Pi summarize long chats sooner. Press `Cmd+K` (`Ctrl+K` on Windows and Linux) and choose **Set auto-compact budget**.",
    ],
  },
  { version: "3.7.0", changes: ["**Plugins** shows the right version of Loom."] },
  { version: "3.6.0", changes: ["Press the folder button under the message box to let Pi use another project."] },
  { version: "3.5.0", changes: ["Open as many chats next to each other as you want. Press `Ctrl+Space`, then `%`."] },
  { version: "3.4.0", changes: ["A message that tags you stays in your Inbox until you press **Done**, for up to 30 days."] },
  { version: "3.3.0", changes: ["Drag a chat from the sidebar to open it next to another one."] },
  { version: "3.2.0", changes: ["Only Loom's app for the terminal changed."] },
  { version: "3.1.0", changes: ["Ask Pi to check one change in your code for security problems.", "Ask Pi how to organize the code of a website."] },
  {
    version: "3.0.0",
    changes: [
      "Loom works in Pi.",
      "Pi can search the web and read pages.",
      "Open a second chat next to the first one. Press `Ctrl+Space`, then `%`.",
      "Pi can use files from other folders.",
      "Pi has ready-made instructions for many jobs, like reviewing code or writing docs.",
      "If you have a Claude plan, Pi uses it.",
    ],
  },
];

/** What `CHANGELOG.md` has on top of the history, then the history. */
export function withHistory(changelog: readonly Release[]): Release[] {
  const known = changelog.findIndex(({ version }) => HISTORY.some((it) => it.version === version));
  return [...(known === -1 ? changelog : changelog.slice(0, known)), ...HISTORY];
}
