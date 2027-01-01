import type { Release } from "./changelog.ts";

/**
 * Every version since Loom works in Pi, the newest first, in words for a beginner. Changesets writes `CHANGELOG.md`, so its old
 * entries can't be shortened there. Add nothing here: versions after these come from `CHANGELOG.md`.
 */
export const HISTORY: readonly Release[] = [
  { version: "3.21.2", changes: ["If you set a limit for long chats, the meter under the message box now counts up to it."] },
  { version: "3.21.1", changes: ["Chats shared with you no longer say their model is gone when it isn't."] },
  {
    version: "3.21.0",
    changes: [
      "Three small bars under the message box show how busy your computer is. Point at them to see more.",
      "When Pi looks at a picture, you see it in the chat too.",
      "**Annotate** isn't only for text anymore. Use it on a picture, a chart or a whole answer.",
      "Start a message with `/` to pick ready-made instructions for Pi.",
      "**Beads** shows which chats are working on a task, and which tasks are waiting for you. It replaces **Agent Graph**.",
      "If you like short answers in steps, you can now get them in every new chat. Press `Cmd+K` (`Ctrl+K` on Windows and Linux) and choose **Always use ADHD mode**.",
      "Pi can walk you through something one step at a time.",
      "Your computer doesn't have to work as hard while Pi writes.",
    ],
  },
  {
    version: "3.20.0",
    changes: [
      "Pi looks calmer. Liked the old look better? Turn off **Loom theme** under **Plugins**.",
      "Pi can answer with things you can click and fill in, like forms and checklists.",
      "Select a few words in a chat and press **Annotate** to say something about them.",
      "Press the brain next to **Send** if you want short answers in steps.",
      "Press the bell next to **Send** and Pi tells you when it's done.",
      "Choose a model under the message box. Star your favorites to keep them on top.",
      "Keep your tasks in **Beads**. Press **Start** on one and Pi gets to work in a new chat.",
      "Ask Pi what it changed in your code, and it'll show you.",
      "When you're done with a chat, swipe it in the sidebar to archive it.",
      "Pi is easier to use on your phone, with bigger buttons and more room for the chat.",
      "Install `rtk` to make your chats cheaper. It gives Pi less text to read.",
      "Install `tokei` and Pi can count your lines of code.",
    ],
  },
  {
    version: "3.19.0",
    changes: [
      "Drag a chat someone shared with you onto a whiteboard, and you can see how it's going.",
      "Your own chats are blue on a whiteboard. Everyone else gets their own color.",
    ],
  },
  {
    version: "3.18.0",
    changes: [
      "If someone tags you in a chat, it stands out in the sidebar.",
      "Type `@` and pick that chat to show Pi the message.",
      "**Pipelines** now only shows the projects you added to Pi. Paste a token there to connect GitHub or GitLab.",
    ],
  },
  {
    version: "3.17.0",
    changes: [
      "Pi can suggest a chat for each item on your whiteboard. One press starts it.",
      "Switch to another chat and back, and your whiteboard is still where you left it.",
    ],
  },
  {
    version: "3.16.0",
    changes: [
      "**Pipelines** shows the builds of all your GitHub and GitLab projects. If one fails, you can ask Pi to fix it.",
      "You can set up automations yourself now, on their own page.",
      "Type `/watch` and tell Pi what to keep an eye on, like failed builds. It gets to work when something new comes in.",
      "Type `/release` to open a pull request. Pi stays with it until it's merged.",
    ],
  },
  { version: "3.15.0", changes: ["Pi can notify you when there's something new in your Inbox. Turn that on under **Notifications** in your settings."] },
  {
    version: "3.14.0",
    changes: ["Draw on a **Whiteboard** with other people and with Pi.", "Drag a chat onto it, and you can see what Pi is doing in that chat."],
  },
  {
    version: "3.13.0",
    changes: ["Want to keep a chat to yourself? Right-click it and choose **Make private**.", "The sidebar is calmer, with more space around each chat."],
  },
  {
    version: "3.12.0",
    changes: [
      "Ask Pi to do something every morning, or at any time you pick.",
      "The sidebar shows how much of your AI plan you've used.",
      "Chats shared with you open about three times as fast.",
    ],
  },
  { version: "3.11.1", changes: ["Pi is better at finding things in your older chats."] },
  {
    version: "3.11.0",
    changes: [
      "Can't remember what you decided? Ask Pi, and it looks through your older chats.",
      "Shared chats are sorted by person, each in their own folder.",
    ],
  },
  { version: "3.10.0", changes: ["Nothing new here. This one was for Loom's terminal app."] },
  { version: "3.9.0", changes: ["The sidebar groups your chats by what they need from you."] },
  {
    version: "3.8.0",
    changes: [
      "Turn off any part of Loom you don't need under **Plugins**.",
      "When people share their chats with you, you can read them and join in.",
      "Pi can summarize long chats sooner, so they cost less. Press `Cmd+K` (`Ctrl+K` on Windows and Linux) and choose **Set auto-compact budget**.",
    ],
  },
  { version: "3.7.0", changes: ["**Plugins** shows the right version number for Loom."] },
  { version: "3.6.0", changes: ["Need files from another project? Press the folder button under the message box."] },
  { version: "3.5.0", changes: ["Put as many chats side by side as you like. Press `Ctrl+Space`, then `%`."] },
  { version: "3.4.0", changes: ["When someone tags you, the message stays in your Inbox until you press **Done**. After 30 days, it goes away by itself."] },
  { version: "3.3.0", changes: ["Drag a chat out of the sidebar to open it next to the one you're in."] },
  { version: "3.2.0", changes: ["Nothing new here. This one was for Loom's terminal app."] },
  { version: "3.1.0", changes: ["Ask Pi to check a change in your code for security problems.", "Ask Pi how to organize the code of your website."] },
  {
    version: "3.0.0",
    changes: [
      "This is the first Loom for Pi.",
      "Pi can look things up on the web.",
      "Put two chats side by side. Press `Ctrl+Space`, then `%`.",
      "Pi can use files outside your project.",
      "Loom comes with ready-made instructions for Pi, like how to review code or write docs.",
      "If you have a Claude plan, Pi uses that.",
    ],
  },
];

/** What `CHANGELOG.md` has on top of the history, then the history. */
export function withHistory(changelog: readonly Release[]): Release[] {
  const known = changelog.findIndex(({ version }) => HISTORY.some((it) => it.version === version));
  return [...(known === -1 ? changelog : changelog.slice(0, known)), ...HISTORY];
}
