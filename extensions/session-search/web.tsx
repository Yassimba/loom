import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { SEARCH_TOOL } from "./contract.ts";
import { messages } from "./messages.ts";

export default defineFacet((_host, self) => {
  self.contribute(Translations, messages.translations);
  toolCard(self, SEARCH_TOOL, {
    describe: () => ({ kind: "search", verb: messages.message("searched") }),
    running: () => ({ kind: "search", verb: messages.message("searching") }),
  });
});
