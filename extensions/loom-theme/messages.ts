import { themePlugin } from "./plugin.ts";

export const messages = themePlugin.messages({
  en: {
    resetOrder: "Reset order",
    apps: "Apps",
    markUnread: "Mark as unread",
    markRead: "Mark as read",
    archivedChat: (name: string) => `Archived ${name}`,
    undo: "Undo",
    cantArchive: "You can't archive this session.",
  },
});
