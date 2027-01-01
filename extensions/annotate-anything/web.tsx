import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { Components, command, componentOf } from "@earendil-works/pi-roam/v1/web";
import { mentionType } from "@earendil-works/pi-roam/v1/web/mentions";
import { AnswerFoot, composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { Annotating } from "./annotating.tsx";
import { AnnotationChip, AnnotationLook } from "./annotation-chip.tsx";
import { AnswerFootWithAnnotate } from "./answer-foot.tsx";
import { AnnotateCommand } from "./command.ts";
import { AnnotationMention, annotationLabel } from "./contract.ts";
import { messages } from "./messages.ts";
import { annotatePlugin } from "./plugin.ts";
import { QuoteIcon } from "./quote-icon.tsx";

export default defineFacet((_host, self) => {
  self.contribute(Translations, messages.translations);
  mentionType(self, AnnotationMention, {
    title: messages.message("annotations"),
    icon: QuoteIcon,
    chip: AnnotationChip,
    look: { shows: () => true, component: AnnotationLook },
    describe: () => messages.message("annotation"),
    dragText: ({ comment, ...annotated }) =>
      `${(annotated.thing === undefined ? annotated.text : annotationLabel(annotated)).replace(/^/gm, "> ")}${comment === "" ? "" : `\n\n${comment}`}`,
  });
  self.contribute(Components, [componentOf(AnswerFoot, AnswerFootWithAnnotate, { replaces: true })]);
  command(self, AnnotateCommand);
  // Phones show all parts of the "below" slot.
  composerPart(self, { slot: "below", part: annotatePlugin.id("annotating"), component: Annotating });
});
