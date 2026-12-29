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
    attention: "Needs a look",
    comingUp: "Coming up",
    byWebhook: "Waiting for a webhook",
    off: "Off",
    lastFailed: "Last run failed",
    addMore: "To add one, ask the agent in any session.",
    noneTitle: "Nothing runs by itself yet",
    none: "Ask the agent in any session, in your own words:",
    example1: "Every morning at 8, give me the news about batteries.",
    example2: "Remind me at 5 to call Ann.",
    example3: "When CI fails, tell me why.",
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
    once: "Once",
    onWebhook: "When its webhook is called",
    next: (moment: string) => `Next run ${moment}`,
    paused: "Paused",
    done: "Done",

    // One automation.
    runNow: "Run now",
    pause: "Pause",
    resume: "Resume",
    openChat: "Open chat",
    copyAddress: "Copy webhook address",
    copied: "Copied. Anyone with this address can start the automation.",
    copiedLocal: "Copied. It only works on this computer or its network. For the internet, turn on Remote access under Global, Radius.",
    settings: "Rename or delete",
    task: "Task",
    check: "Only runs when this command finds something new",
    changeByAsking: "To change it, ask the agent in its chat.",
    runs: "Runs",
    noRuns: "It has not run yet.",
    tryAgain: "Try again",
    checking: "Checking",
    working: "Working",
    finished: "Done",
    quiet: "Nothing new",
    skipped: "Skipped",
    failed: "Failed",

    // In the chat.
    ranSchedule: "started on time",
    ranWebhook: "started because its webhook was called",
    ranHand: "started by hand",
    set: "Set up an automation",
    setting: "Setting up an automation",
    setTimes: (count: number, place: "first" | "later") => `${place === "first" ? "Set" : "set"} up ${count === 1 ? "an automation" : `${count} automations`}`,
    managed: "Looked after automations",
    managing: "Looking after automations",
    managedTimes: (_count: number, place: "first" | "later") => `${place === "first" ? "Looked" : "looked"} after automations`,
  },
});
