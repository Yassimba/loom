import { defineFacet } from "@earendil-works/pi-roam/v1";
import { mentionExpander } from "@earendil-works/pi-roam/v1/worker/mentions";
import { CitationMention } from "./contract.ts";
import { citationIds, expandCitation } from "./expansion.ts";

export default defineFacet((_host, self) => {
  mentionExpander(self, CitationMention, {
    ids: citationIds,
    available: () => ({ kind: "readable" }),
    expand: async (subject, at, budget) => {
      const isSameConversation = subject.conversation === at.conversation && subject.session === at.objects.here.info.value.workspace;
      return expandCitation(subject, isSameConversation, budget);
    },
  });
});
