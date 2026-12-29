import { privateSessions } from "./plugin.ts";

export const messages = privateSessions.messages({
  en: {
    new: "New private session",
    unnamed: "Private session",
    hide: "Make private",
    share: "Share again",
    hideCommand: "Make session private",
    shareCommand: "Share session again",
    hidden: "Hide session",
  },
});
