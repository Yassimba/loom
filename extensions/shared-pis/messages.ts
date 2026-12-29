import { sharedPis as plugin } from "./plugin.ts";

export const messages = plugin.messages({
  en: {
    title: "Shared Pis",
    note: "Agents can read the sessions on Pis other people share with you. They can do so only while they answer a message of yours.",
    hidden: "Disabled here: agents here and below can't read the Pis shared with you.",
    list: "List shared Pis and their sessions",
    search: "Search messages",
    read: "Read conversations",
    rename: "Rename the people behind them",
    sessions: "Shared sessions",
    session: "shared session",
    open: "Open shared session…",
    openFor: (query: string) => `Open shared session “${query}”`,
    find: "Name, project or person",
    projectsOf: (owner: string) => `${owner}’s projects`,
    connecting: "Connecting…",
    offline: "Offline",
    failed: "Can't connect. Trying again…",
    nothing: "No sessions shared with you",
    openIn: (owner: string) => `Open in ${owner}’s Pi`,
    close: "Close",
    older: "Show earlier messages",
    steps: (count: number) => (count === 1 ? "1 step" : `${count} steps`),
    unnamed: "New session",
    all: (count: number) => `Show all ${count}`,
  },
});
