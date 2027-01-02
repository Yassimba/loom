/** Something a person can do with Loom. `prompt` fills the message box, `how` says where to click. */
export type Feature = {
  /** The id after `yassimba.` in its `plugin.json`. For Annotate anything, that is still `cite`. */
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
        does: "Get more than text",
        what: "Pi can also give you a checklist, a form, a chart or a small calculator.",
        prompt: "Make me a packing list for a weekend away that I can tick off.",
      },
      {
        plugin: "web-search",
        does: "Look something up on the web",
        what: "Pi reads the pages for you and tells you where it found things.",
        prompt: "Search the web: what is the newest version of Node.js, and what changed in it?",
      },
      {
        plugin: "shared-pis",
        does: "Find something in an older chat",
        what: "Can't remember what you decided? Ask Pi. It helps to add a word you do remember.",
        prompt: "What did we decide in an earlier chat about ",
      },
      {
        plugin: "whiteboard",
        does: "Draw an idea together",
        what: "You and Pi draw on the same board.",
        prompt: "Draw on the whiteboard how signing up for a website works, step by step.",
      },
      {
        plugin: "loom",
        does: "Get short answers, step by step",
        what: "ADHD mode starts with what you can do now and skips the rest. It's for anyone who likes that.",
        how: "Press the brain next to Send.",
      },
      {
        plugin: "cite",
        does: "Annotate anything",
        what: "Comment on a few words, a picture or a part of a chart. Tag someone with @ to ask them instead of Pi.",
        how: "Select a few words in an answer and press Annotate.",
      },
    ],
  },
  {
    title: "Work on code",
    features: [
      {
        plugin: "code-view",
        does: "See what changed",
        what: "Pi shows you the changed lines and tells you what they do.",
        prompt: "Show me what changed in this project, and start with the important part.",
        how: "Pick a project above the message box, then press Send.",
      },
      {
        plugin: "projections",
        does: "See how your code fits together",
        what: "Pi draws it for you, and marks what you've changed.",
        prompt: "Draw how the parts of this project depend on each other.",
        how: "Pick a project above the message box, then press Send.",
      },
      {
        plugin: "pipelines",
        does: "See which builds failed",
        what: "You get all your GitHub and GitLab projects on one page. If a build fails, Pi can fix it.",
        how: "Open Pipelines in the sidebar.",
        owner: true,
      },
      {
        plugin: "beads",
        does: "Keep track of your tasks",
        what: "Press Start on a task and Pi gets to work on it in a new chat.",
        how: "Press Cmd+K (Ctrl+K on Windows and Linux) and choose Open Beads.",
        owner: true,
      },
      {
        plugin: "folders",
        does: "Use files from another folder",
        what: "Pi can read and change files outside your project too.",
        how: "Press the folder button under the message box.",
      },
      {
        plugin: "line-count",
        does: "Count lines of code",
        what: "Pi really counts them, so you don't get a guess.",
        prompt: "How many lines of code does this project have?",
        how: "Pick a project above the message box, then press Send.",
        needs: "tokei",
      },
      {
        plugin: "image-strip",
        does: "See the pictures Pi looked at",
        what: "They show up in the chat by themselves.",
        how: "Click one to make it bigger.",
      },
    ],
  },
  {
    title: "Let work run without you",
    features: [
      {
        plugin: "automations",
        does: "Get something done every morning",
        what: "Pi starts by itself and tells you in the same chat how it went. You can pick any other time too.",
        prompt: "Every weekday at 9:00, give me the news about ",
      },
      {
        plugin: "person-tags",
        does: "Hear when Pi is done",
        what: "You don't have to wait around. Your computer or phone tells you.",
        how: "Press the bell next to Send. To hear it on your phone, open Notifications in your settings there.",
      },
    ],
  },
  {
    title: "Work with others",
    features: [
      {
        plugin: "person-tags",
        does: "Ask someone to take a look",
        what: "Tag them in a chat, and your message shows up in their Inbox.",
        how: "Type @ and their name. They'll need access to the chat.",
      },
      {
        plugin: "shared-pis",
        does: "Join a chat someone shared with you",
        what: "You can read along and write to their Pi.",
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
        does: "See two things at once",
        what: "Put another chat, a file or a terminal next to this one. Need more room? Let one of them fill the window.",
        how: "Use the split and zoom buttons at the top right of a pane.",
      },
      {
        plugin: "loom-theme",
        does: "Pick a model you like",
        what: "Star your favorites and they stay on top.",
        how: "Press the model's name under the message box.",
      },
      {
        plugin: "subscriptions",
        does: "See how much of your plan is left",
        what: "The ring fills up as you use your AI plan.",
        how: "Point at a ring at the bottom of the sidebar.",
        owner: true,
      },
      {
        plugin: "system-resources",
        does: "See how busy the computer is",
        what: "Is everything slow? See if the computer Pi runs on is full or working hard.",
        how: "Point at the three small bars under the message box.",
        owner: true,
      },
      {
        plugin: "autocompact",
        does: "Spend less on long chats",
        what: "Pi can sum up the older messages sooner, so each answer costs less.",
        how: "Press Cmd+K (Ctrl+K on Windows and Linux) and type autocompact.",
      },
      {
        plugin: "rtk",
        does: "Make every chat cheaper",
        what: "Pi gets less text to read when it runs commands.",
        how: "It works by itself.",
        needs: "rtk",
      },
      {
        plugin: "claude",
        does: "Use your Claude plan",
        what: "What you do in Pi counts toward your plan, and not as extra usage.",
        how: "Sign in to Claude, and that's it.",
        owner: true,
      },
    ],
  },
];

export type StepId = "card" | "annotate" | "skill";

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
    does: "Answer Pi with a click",
    what: "Pi asks you something and you click your answer, so you type less. Try it by planning your week.",
    prompt: "Help me plan my week. Ask me one question first, as a card with answers I can click.",
    before: "Your message is ready. Change it if you like, then press Send.",
    after: "Pi is about to ask you something. Click your answer when you see it.",
  },
  {
    id: "annotate",
    plugin: "cite",
    does: "Annotate anything",
    what: "Like the answer, but not all of it? Select the part you mean and tell Pi what to change.",
    prompt: "Give me a simple plan for this week, in three short lines.",
    before: "You'll need an answer to try this on. Press Send to get one.",
    after: "Select a few words in Pi's answer and press Annotate. Type what you'd like changed and press Enter. Then press Send.",
  },
  {
    id: "skill",
    plugin: "loom",
    does: "Pick a job from a list",
    what: "Some jobs come with instructions, so you don't have to write them. Explaining something in simple words is one of them.",
    before: "Type /explain and pick explain-simply. Add what you're curious about, like “how Wi-Fi works”, and press Send.",
    after: "Type /explain and pick explain-simply. Add what you're curious about, like “how Wi-Fi works”, and press Send.",
  },
];

/** `id` is new for each piece of news, because Pi remembers which ones a person saw. */
export type News = {
  readonly id: string;
  readonly plugin: string;
  readonly title: string;
  /** What it does and where to click, for someone who never saw it. */
  readonly what: string;
  readonly picture: "reply" | "drawing" | "strip";
  readonly prompt?: string;
  readonly owner?: true;
};

/** The biggest changes of the next release, at most three. Replace the old ones: they stay in the changelog. */
export const NEWS: readonly News[] = [
  {
    id: "ask-someone",
    plugin: "cite",
    title: "Ask someone about an answer",
    what: "Curious what someone thinks? Press the pen under an answer, type @ and their name, and ask. Pi won't answer unless you tag it.",
    picture: "reply",
  },
  {
    id: "projections",
    plugin: "projections",
    title: "See how your code fits together",
    what: "Pi can draw it for you. Pick a project above the message box, then press Send.",
    picture: "drawing",
    prompt: "Draw how the parts of this project depend on each other.",
  },
  {
    id: "chat-strip",
    plugin: "loom-theme",
    title: "Find something in a long chat",
    what: "The marks on the right are your messages, pictures and more. Click one to jump to it.",
    picture: "strip",
  },
];

export const fullName = (plugin: string) => `yassimba.${plugin}`;
