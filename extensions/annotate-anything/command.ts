import { type Command, EditIcon } from "@earendil-works/pi-roam/v1/web";
import { messages } from "./messages.ts";
import { annotatePlugin } from "./plugin.ts";

export const AnnotateCommand: Command = {
  id: annotatePlugin.id("cite"),
  title: messages.message("annotateCommand"),
  icon: EditIcon,
  keys: ["mod+alt+m"],
};
