import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { CheckRow, command, GroupIcon, pageHold } from "@earendil-works/pi-roam/v1/web";
import { CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { modalRouteView } from "@earendil-works/pi-roam/v1/web/kit";
import { SHARED_PIS_SWITCHES, SharedPisTools } from "./contract.ts";
import { messages } from "./messages.ts";
import { Peek, PeekPart, peekRoute } from "./peek.tsx";
import { OpenShared, OpenSharedHold, sharedSessionPage } from "./pick.tsx";
import { sharedPis as plugin } from "./plugin.ts";
import { SharedPisSection } from "./rail.tsx";

export default defineFacet((_host, self) => {
  self.contribute(Translations, messages.translations);
  self.contribute(CodingRailSections, [{ slot: "header", part: plugin.id("rail"), order: 90, component: SharedPisSection }]);
  command(self, OpenShared);
  pageHold(self, OpenSharedHold);
  sharedSessionPage(self);
  modalRouteView(self, { id: Peek, component: PeekPart, route: peekRoute });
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
