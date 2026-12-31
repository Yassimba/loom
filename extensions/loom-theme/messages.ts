import { themePlugin } from "./plugin.ts";

export const messages = themePlugin.messages({
  en: {
    resetOrder: "Reset order",
    apps: "Apps",
    markUnread: "Mark as unread",
    markRead: "Mark as read",
    archive: "Archive",
    archivedChat: (name: string) => `Archived ${name}`,
    undo: "Undo",
    cantArchive: "You can't archive this chat.",
    model: "Model",
    chooseModel: "Choose a model",
    searchModels: "Search models",
    noModelsFound: "No models found",
    allModels: "All models",
    back: "Back",
    showSidebar: "Show sidebar",
    starInAll: "Star models under All models to keep them here.",
    favorites: "Favorites",
    noFavorites: "Star a model to keep it here",
    favorite: (name: string) => `Favorite ${name}`,
    thinking: "Thinking",
    noThinking: "Not for this model",
    pickedModel: (name: string) => `Model: ${name}`,
  },
});
