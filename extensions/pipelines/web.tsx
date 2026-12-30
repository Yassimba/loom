import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { MonitoringIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { CodingRailRows, CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { PageKind, PageView } from "./contract.ts";
import { messages } from "./messages.ts";
import { OwnRow, PipelinesLink, PipelinesPage } from "./page.tsx";
import { pipelines as plugin } from "./plugin.ts";

export default defineFacet((_host, self) => {
  self.contribute(Translations, messages.translations);
  self.contribute(CodingRailSections, [{ slot: "header", part: plugin.id("page"), order: 4, component: PipelinesLink }]);
  self.contribute(CodingRailRows, [{ kind: PageKind.name, icon: OwnRow }]);
  thingPage(self, PageKind, {
    title: messages.message("title"),
    icon: MonitoringIcon,
    views: [{ id: PageView, title: messages.message("title"), area: "main", component: PipelinesPage }],
    face: { share: false, manage: [] },
  });
});
