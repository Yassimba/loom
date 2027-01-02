import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { command, MenuBookIcon, pageHold, thingPage } from "@earendil-works/pi-roam/v1/web";
import { CodingRailRows, CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { PageKind, PageView } from "./contract.ts";
import { UnderBox } from "./help.tsx";
import { messages } from "./messages.ts";
import { GuideCommands, GuideLink, GuidePage, OpenGuide, OpenNews, OwnRow } from "./page.tsx";
import { guide } from "./plugin.ts";
import { UpdateHold } from "./update.tsx";

export default defineFacet((_host, self) => {
  self.contribute(Translations, messages.translations);
  self.contribute(CodingRailSections, [{ slot: "header", part: guide.id("page"), order: 6, component: GuideLink }]);
  self.contribute(CodingRailRows, [{ kind: PageKind.name, icon: OwnRow }]);
  thingPage(self, PageKind, {
    title: messages.message("title"),
    icon: MenuBookIcon,
    views: [{ id: PageView, title: messages.message("title"), area: "main", component: GuidePage }],
    face: { share: false, manage: [] },
  });
  command(self, OpenGuide);
  command(self, OpenNews);
  pageHold(self, GuideCommands);
  pageHold(self, UpdateHold);
  composerPart(self, { slot: "below", part: guide.id("help"), component: UnderBox });
});
