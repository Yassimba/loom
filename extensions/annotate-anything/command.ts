import type { Command } from "@earendil-works/pi-roam/v1/web";
import { messages } from "./messages.ts";
import { annotatePlugin } from "./plugin.ts";
import { QuoteIcon } from "./quote-icon.tsx";

export const AnnotateCommand: Command = {
  id: annotatePlugin.id("cite"),
  title: messages.message("annotateCommand"),
  icon: QuoteIcon,
  keys: ["mod+alt+m"],
};
