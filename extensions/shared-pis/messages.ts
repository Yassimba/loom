import { sharedPis as plugin } from "./plugin.ts";

export const messages = plugin.messages({
  en: {
    title: "Shared sessions",
    note: "Agents can read the sessions on Pis other people share with you. They can do so only while they answer a message of yours.",
    hidden: "Disabled here: agents here and below can't read the Pis shared with you.",
    list: "List shared Pis and their sessions",
    search: "Search messages",
    read: "Read conversations",
    rename: "Rename the people behind them",
    sessions: "Shared sessions",
    session: "shared session",
    connecting: "Connecting…",
    offline: "Offline",
    failed: "Reconnecting…",
    nothing: "No sessions",
    unnamed: "New session",
    all: (count: number) => `Show all ${count}`,
  },
});
