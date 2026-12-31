import type { Command } from "@earendil-works/pi-roam/v1/web";
import { messages } from "./messages.ts";
import { citePlugin } from "./plugin.ts";
import { QuoteIcon } from "./quote-icon.tsx";

export const CiteCommand: Command = {
  id: citePlugin.id("cite"),
  title: messages.message("citeCommand"),
  icon: QuoteIcon,
  keys: ["mod+alt+m"],
};
