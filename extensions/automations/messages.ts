import { automations as plugin } from "./plugin.ts";

export const messages = plugin.messages({
  en: {
    kind: "Automation",
    all: "Automations",
    tickRead: "See it and its runs",
    tickEdit: "Change it, pause it and run it",
    tickOverview: "Open the list of automations",
    makeInSession: "Ask the agent in a session to set up an automation.",

    // The overview.
    off: "Paused and done",
    noneTitle: "Let work start by itself",
    none: "Start from an example, or ask the agent in any session.",
    example1: "Morning news",
    example1Task:
      "Give me the three most important news items of the last day about AI and software, one sentence each, with a link. Say so if nothing is worth reading.",
    example2: "Open pull requests",
    example2Task: "List my open pull requests on GitHub that wait for me, the oldest first, and say what each needs.",
    example3: "Week review",
    example3Task: "Look at this week's commits in my projects and sum up what got done, in five sentences at most.",

    // The form.
    new: "New automation",
    editTitle: "Edit automation",
    edit: "Edit",
    create: "Create",
    save: "Save",
    taskPlaceholder: "What should the agent do?",
    repeat: "Repeat",
    repeatHour: "Every hour",
    repeatDay: "Every day",
    repeatWeekdays: "Weekdays",
    repeatWeek: "Every week",
    repeatOnce: "Once",
    repeatWebhook: "By webhook",
    repeatCustom: "Custom (cron)",
    weekday: "Day",
    time: "Time",
    late: "This time has passed.",
    cron: "Cron",
    moreOptions: "More options",
    name: "Name",
    checkHint: "A command. The agent starts only if it prints something new.",
    project: "Project",
    noProject: "None",
    mayNotMake: "You may not start chats there. Pick another project.",

    // The days.
    today: "Today",
    countDone: (count: number) => `${count} done`,
    countQuiet: (count: number) => `${count} with nothing new`,
    countSkipped: (count: number) => `${count} skipped`,
    countFailed: (count: number) => `${count} failed`,
    planned: "planned",
    noRunsThen: "no runs",
    threeWeeks: (runs: string) => `Last three weeks: ${runs}`,
    more: "Show more",

    // When it runs.
    everyMinutes: (count: number) => (count === 1 ? "Every minute" : `Every ${count} minutes`),
    everyHours: (count: number, minute: number) => {
      const plan = count === 1 ? "Every hour" : `Every ${count} hours`;
      return minute === 0 ? plan : `${plan}, ${minute} past`;
    },
    everyDay: (time: string) => `Every day at ${time}`,
    weekdays: (time: string) => `Weekdays at ${time}`,
    onDays: (days: string, time: string) => `${days} at ${time}`,
    inZone: (plan: string, zone: string) => `${plan} (${zone})`,
    onWebhook: "By webhook",
    next: (moment: string) => `Next run ${moment}`,
    paused: "Paused",

    // One automation.
    runNow: "Run now",
    pause: "Pause",
    resume: "Resume",
    openChat: "Open chat",
    copyAddress: "Copy webhook address",
    copied: "Copied. Anyone with this address can start the automation.",
    copiedLocal: "Copied. It only works on this computer or its network. For the internet, turn on Remote access under Global, Radius.",
    settings: "Settings",
    task: "Task",
    check: "Check first",
    runs: "Runs",
    noRuns: "No runs yet",
    tryAgain: "Try again",
    checking: "Checking",
    working: "Working",
    finished: "Done",
    quiet: "Nothing new",
    skipped: "Skipped",
    failed: "Failed",

    // In the chat.
    ranWebhook: "by webhook",
    ranHand: "by hand",
    set: "Set up an automation",
    setting: "Setting up an automation",
    setTimes: (count: number, place: "first" | "later") => `${place === "first" ? "Set" : "set"} up ${count === 1 ? "an automation" : `${count} automations`}`,
    managed: "Looked after automations",
    managing: "Looking after automations",
    managedTimes: (_count: number, place: "first" | "later") => `${place === "first" ? "Looked" : "looked"} after automations`,
  },
});
