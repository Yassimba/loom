/** Something a person can do with Loom. `prompt` fills the message box, `how` says where to click. */
export type Feature = {
  readonly plugin: string;
  readonly does: string;
  readonly what: string;
  readonly prompt?: string;
  readonly how?: string;
  /** What it needs on the computer that Pi runs on. */
  readonly needs?: string;
  /** Only an owner of this Pi sees it. */
  readonly owner?: true;
};

export type Goal = { readonly title: string; readonly features: readonly Feature[] };

export const GOALS: readonly Goal[] = [
  {
    title: "Get better answers",
    features: [
      {
        plugin: "genui",
        does: "Get an answer you can use",
        what: "The agent can answer with a checklist, a form, a chart or a small calculator.",
        prompt: "Make me a packing list for a weekend away that I can tick off.",
      },
      {
        plugin: "web-search",
        does: "Look something up on the web",
        what: "The agent searches, reads the pages and tells you where it found things.",
        prompt: "Search the web: what is the newest version of Node.js, and what changed in it?",
      },
      {
        plugin: "shared-pis",
        does: "Find something from an older chat",
        what: "Ask in your own words, with a word you remember.",
        prompt: "What did we decide in an earlier chat about ",
      },
      {
        plugin: "whiteboard",
        does: "Draw an idea together",
        what: "You and the agent draw on the same board.",
        prompt: "Draw on the whiteboard how signing up for a website works, step by step.",
      },
      {
        plugin: "loom",
        does: "Get short answers in steps",
        what: "ADHD mode puts the next action first and leaves out side topics. Anyone can use it.",
        how: "Press the brain beside Send.",
      },
      {
        plugin: "cite",
        does: "Comment on exact words",
        what: "The agent sees which words, picture or part of a chart you mean.",
        how: "Select some text in an answer and press Cite.",
      },
    ],
  },
  {
    title: "Work on code",
    features: [
      {
        plugin: "code-view",
        does: "See what changed",
        what: "The agent shows the changed lines in the chat and says what they do.",
        prompt: "Show me what changed in this project, and start with the important part.",
        how: "Choose a project above the message box before you press Send.",
      },
      {
        plugin: "projections",
        does: "See what a change does to the whole",
        what: "Draws your packages, build jobs or database, and marks what your branch changes.",
        prompt: "Draw how the parts of this project depend on each other.",
        how: "Choose a project above the message box before you press Send.",
      },
      {
        plugin: "pipelines",
        does: "See which builds failed",
        what: "Shows your GitHub and GitLab projects, what runs now and what needs you.",
        how: "Open Pipelines in the sidebar.",
        owner: true,
      },
      {
        plugin: "beads",
        does: "Keep a list of tasks",
        what: "Start a chat on a task, and see which chat works on what.",
        how: "Press Cmd+K (Ctrl+K on Windows and Linux) and choose Open Beads. The page installs what it needs.",
        owner: true,
      },
      {
        plugin: "folders",
        does: "Use files from another folder",
        what: "Lets the agent read and change files outside this project.",
        how: "Press the folder button below the message box.",
      },
      {
        plugin: "line-count",
        does: "Count lines of code",
        what: "The agent counts them instead of guessing.",
        prompt: "How many lines of code does this project have?",
        how: "Choose a project above the message box before you press Send.",
        needs: "tokei",
      },
      {
        plugin: "image-strip",
        does: "See the images the agent looked at",
        what: "Screenshots and other images show in the chat, under the work they belong to.",
        how: "They show by themselves. Select one to see it full size.",
      },
    ],
  },
  {
    title: "Let work run without you",
    features: [
      {
        plugin: "automations",
        does: "Do something every morning",
        what: "The agent starts by itself and reports in the same chat.",
        prompt: "Every weekday at 9:00, give me the news about ",
      },
      {
        plugin: "person-tags",
        does: "Hear when the agent is done",
        what: "You get a notification on your computer or phone.",
        how: "Press the bell beside Send in a chat. For a phone, open Notifications in your settings.",
      },
    ],
  },
  {
    title: "Work with others",
    features: [
      {
        plugin: "person-tags",
        does: "Tag someone in a chat",
        what: "The message appears in their Inbox.",
        how: "Type @ and their name. They need access to the chat first.",
      },
      {
        plugin: "shared-pis",
        does: "See the chats that others share with you",
        what: "You can read them and write to their agent.",
        how: "Sign in to Radius in the settings of Global. Then open Shared sessions in the sidebar.",
        owner: true,
      },
    ],
  },
  {
    title: "Look, limits and speed",
    features: [
      {
        plugin: "split-chat",
        does: "Put two chats side by side",
        what: "Follow one while you write in the other.",
        how: "Press Ctrl+Space, then %.",
      },
      {
        plugin: "loom-theme",
        does: "Pick a model you like",
        what: "Star your favorites, so they are always on top.",
        how: "Press the name of the model under the message box.",
      },
      {
        plugin: "subscriptions",
        does: "See how much of your plan is left",
        what: "A ring fills up as you use an AI plan.",
        how: "Point at a ring at the bottom of the sidebar.",
        owner: true,
      },
      {
        plugin: "system-resources",
        does: "See how busy the computer is",
        what: "Shows the processor, memory and disk of the computer that Pi runs on.",
        how: "Point at the three small bars under the message box.",
        owner: true,
      },
      {
        plugin: "autocompact",
        does: "Spend less on long chats",
        what: "Pi summarises older messages sooner, so each answer costs less.",
        how: "Press Cmd+K (Ctrl+K on Windows and Linux) and type autocompact.",
      },
      {
        plugin: "rtk",
        does: "Shorten what commands print",
        what: "The agent reads less text, so a chat costs less.",
        how: "It works by itself.",
        needs: "rtk",
      },
      {
        plugin: "claude",
        does: "Use your Claude plan",
        what: "Requests count toward your Claude subscription, not as extra usage.",
        how: "It works by itself once you sign in to Claude.",
        owner: true,
      },
    ],
  },
];

export type StepId = "card" | "cite" | "skill";

export type Step = {
  readonly id: StepId;
  readonly plugin: string;
  readonly does: string;
  readonly what: string;
  /** Fills the message box of a new chat. */
  readonly prompt?: string;
  /** What to do before the message is sent, and after it. */
  readonly before: string;
  readonly after: string;
};

export const STEPS: readonly Step[] = [
  {
    id: "card",
    plugin: "genui",
    does: "Get an answer you can click",
    what: "Ask for help with your week. You pick from buttons, so you type less.",
    prompt: "Help me plan my week. Ask me one question first, as a card with answers I can click.",
    before: "Press Send. You can change the text first.",
    after: "Wait for the question. Then click an answer.",
  },
  {
    id: "cite",
    plugin: "cite",
    does: "Comment on exact words",
    what: "Select a few words in an answer and say what you want changed. The agent sees which words you mean.",
    prompt: "Give me a simple plan for this week, in three short lines.",
    before: "Press Send. You need an answer to comment on.",
    after: "Select a few words in an answer and press Cite. Write what should change, press Enter, and then Send.",
  },
  {
    id: "skill",
    plugin: "loom",
    does: "Use ready-made instructions",
    what: "Type / to pick a job the agent has good instructions for, such as explaining something.",
    before: "Type /explain and pick explain-simply. Add what you want explained, such as “a git branch”. Then press Send.",
    after: "Type /explain and pick explain-simply. Add what you want explained, such as “a git branch”. Then press Send.",
  },
];

/** `id` is new for each piece of news, because Pi remembers which ones a person saw. */
export type News = {
  readonly id: string;
  readonly plugin: string;
  readonly title: string;
  readonly what: string;
  readonly picture: "reply" | "drawing" | "strip";
  readonly how: string;
  readonly prompt?: string;
  readonly owner?: true;
};

/** The biggest changes of the next release, at most three. Replace the old ones: they stay in the changelog. */
export const NEWS: readonly News[] = [
  {
    id: "reply-to-people",
    plugin: "shared-pis",
    title: "Reply to a message",
    what: "Ask someone what they think of a message, also one of Pi's. It goes to the people in the chat, not to Pi.",
    picture: "reply",
    how: "Press the speech bubble at a message. Type @ to tag someone who can open the chat.",
  },
  {
    id: "projections",
    plugin: "projections",
    title: "See what a change does to the whole",
    what: "The agent draws your packages, build jobs or database, and marks what your branch changes.",
    picture: "drawing",
    how: "Choose a project above the message box before you press Send.",
    prompt: "Draw how the parts of this project depend on each other.",
  },
  {
    id: "chat-strip",
    plugin: "loom-theme",
    title: "Find your way in a long chat",
    what: "A strip beside the chat marks your messages, tags, commits, pictures, errors and more.",
    picture: "strip",
    how: "Click a mark to go there, or drag the strip to scroll. On a phone, it shows while you scroll.",
  },
];

export const fullName = (plugin: string) => `yassimba.${plugin}`;
