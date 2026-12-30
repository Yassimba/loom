import { subscriptionsPlugin } from "./plugin.ts";

export const messages = subscriptionsPlugin.messages({
  en: {
    title: "Subscriptions",
    railShowLabel: "Show subscriptions in the sidebar",
    railShowDescription: "See how much of each plan you have used. When off, only a small ring stays.",
    commandToggleSidebar: "Show or hide subscriptions in the sidebar",
    commandOpenSettings: "Open subscriptions settings…",
    refreshLabel: "Refresh",
    autoSwitchLabel: "Switch Claude accounts automatically",
    autoSwitchAbout: "When one reaches its limit, the chat moves to the account with the most left, but never to one that can cost extra.",
    autoSwitchSkips: (accounts: string) => `Skips ${accounts}, because extra usage is on there or unknown.`,
    autoSwitchOffer: "Switch accounts automatically…",
    continuedOn: (account: string) => `Claude limit reached. This chat now uses ${account}`,
    continuedElsewhere: "Claude limit reached. This chat now uses another account",
    showSidebarPane: "Show in sidebar",
    inUse: "In use",
    inUseAbout: "The open chat uses this account",
    resetsIn: (time: string) => (time === "now" ? "Starts over now" : `Starts over in ${time}`),
    updated: "Updated",
    viewChatGPTUsage: "Open ChatGPT usage",
    lastChecked: (at: string) => `Showing usage from ${at}`,
    unusedLimits: (names: string) => `Not used yet: ${names}`,
    used: (account: string, share: string) => `${account}, ${share} used`,
    noMetered: "No limits to show",
  },
});
