import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { Components, command, componentOf } from "@earendil-works/pi-roam/v1/web";
import { mentionType } from "@earendil-works/pi-roam/v1/web/mentions";
import { AnswerFoot, composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { AnswerFootWithCite } from "./answer-foot.tsx";
import { CitationChip, CitationLook } from "./citation-chip.tsx";
import { Citing } from "./citing.tsx";
import { CiteCommand } from "./command.ts";
import { CitationMention, citationLabel } from "./contract.ts";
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
    dragText: ({ comment, ...cited }) =>
      `${(cited.thing === undefined ? cited.text : citationLabel(cited)).replace(/^/gm, "> ")}${comment === "" ? "" : `\n\n${comment}`}`,
  });
  self.contribute(Components, [componentOf(AnswerFoot, AnswerFootWithCite, { replaces: true })]);
  command(self, CiteCommand);
  // Phones show all parts of the "below" slot.
  composerPart(self, { slot: "below", part: citePlugin.id("citing"), component: Citing });
});
