import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { mentionType } from "@earendil-works/pi-roam/v1/web/mentions";
import { composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { CitationChip, CitationLook } from "./citation-chip.tsx";
import { Citing } from "./citing.tsx";
import { CitationMention } from "./contract.ts";
import { messages } from "./messages.ts";
import { citePlugin } from "./plugin.ts";
import { QuoteIcon } from "./quote-icon.tsx";

export default defineFacet((_host, self) => {
  self.contribute(Translations, messages.translations);
  mentionType(self, CitationMention, {
    title: messages.message("citations"),
    icon: QuoteIcon,
    chip: CitationChip,
    look: { shows: () => true, component: CitationLook },
    describe: () => messages.message("citation"),
    dragText: ({ text, comment }) => `${text.replace(/^/gm, "> ")}${comment === "" ? "" : `\n\n${comment}`}`,
  });
  // Phones show all parts of the "below" slot.
  composerPart(self, { slot: "below", part: citePlugin.id("citing"), component: Citing });
});
