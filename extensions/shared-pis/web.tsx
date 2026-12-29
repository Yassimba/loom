import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { CheckRow, GroupIcon, pageHold } from "@earendil-works/pi-roam/v1/web";
import { CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { SHARED_PIS_SWITCHES, SharedPisTools } from "./contract.ts";
import { messages } from "./messages.ts";
import { OtherPis } from "./other-pis.ts";
import { sharedSessionPage } from "./pick.tsx";
import { sharedPis as plugin } from "./plugin.ts";
import { InProjects, InThreads } from "./rail.tsx";

export default defineFacet((_host, self) => {
  self.contribute(Translations, messages.translations);
  self.contribute(CodingRailSections, [
    { slot: "header", part: plugin.id("threads"), order: 90, component: InThreads },
    // Between the projects (50) and the Archive (90).
    { slot: "body", part: plugin.id("projects"), order: 80, component: InProjects },
  ]);
  pageHold(self, OtherPis);
  sharedSessionPage(self);
  switchesPage(self, SharedPisTools, {
    makeRow: CheckRow,
    title: messages.message("title"),
    icon: GroupIcon,
    switches: SHARED_PIS_SWITCHES,
    note: messages.message("note"),
    hiddenLine: messages.message("hidden"),
    labels: {
      list: { label: messages.message("list") },
      search: { label: messages.message("search") },
      read: { label: messages.message("read") },
      rename: { label: messages.message("rename") },
    },
  });
});
