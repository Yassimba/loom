import { defineFacet } from "@earendil-works/pi-roam/v1";
import { mentionExpander } from "@earendil-works/pi-roam/v1/worker/mentions";
import { AnnotationMention } from "./contract.ts";
import { annotationIds, expandAnnotation } from "./expansion.ts";

export default defineFacet((_host, self) => {
  mentionExpander(self, AnnotationMention, {
    ids: annotationIds,
    available: () => ({ kind: "readable" }),
    expand: async (subject, at, budget) => {
      const isSameConversation = subject.conversation === at.conversation && subject.session === at.objects.here.info.value.workspace;
      return expandAnnotation(subject, isSameConversation, budget);
    },
  });
});
