import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { ChatImages } from "./chat-images.tsx";
import { messages } from "./messages.ts";
import { imageStrip } from "./plugin.ts";

export default defineFacet((_host, self) => {
  self.contribute(Translations, messages.translations);
  // Roam has no place for a plugin under the line of an agent's work. From the message box, `ChatImages` finds the chat above it.
  composerPart(self, { slot: "below", part: imageStrip.id("strip"), component: ChatImages });
});
