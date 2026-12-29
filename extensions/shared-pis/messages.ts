import { sharedPis as plugin } from "./plugin.ts";

export const messages = plugin.messages({
  en: {
    title: "Shared sessions",
    note: "Agents can read sessions shared with you, but only while they answer your message.",
    hidden: "Disabled here: agents here and below can't read sessions shared with you.",
    list: "List shared sessions",
    search: "Search messages",
    read: "Read messages",
    rename: "Rename people",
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
