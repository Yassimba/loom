import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { CheckRow, GroupIcon, pageHold } from "@earendil-works/pi-roam/v1/web";
import { CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { composerPart, toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { ChatWithPeople } from "./chat-with-people.tsx";
import { OWN_READ_TOOL, OWN_SEARCH_TOOL, SHARED_PIS_SWITCHES, SharedPisTools } from "./contract.ts";
import { messages } from "./messages.ts";
import { OtherPis } from "./other-pis.ts";
import { sharedSessionPage } from "./pick.tsx";
import { sharedPis as plugin } from "./plugin.ts";
import { NewPrivate, privateSessions } from "./private.tsx";
import { InProjects, InThreads } from "./rail.tsx";
import { Replies } from "./reply.tsx";

export default defineFacet((_host, self) => {
  self.contribute(Translations, messages.translations);
  self.contribute(CodingRailSections, [
    { slot: "header", part: plugin.id("new-private"), order: 10, component: NewPrivate },
    { slot: "header", part: plugin.id("threads"), order: 90, component: InThreads },
    // Between Projects (50) and Archive (90).
    { slot: "body", part: plugin.id("projects"), order: 80, component: InProjects },
  ]);
  pageHold(self, OtherPis);
  sharedSessionPage(self);
  privateSessions(self);
  composerPart(self, { slot: "below", part: plugin.id("reply"), component: Replies });
  composerPart(self, { slot: "controls", part: plugin.id("chat-with-people"), component: ChatWithPeople });
  toolCard(self, OWN_SEARCH_TOOL, {
    describe: () => ({ kind: "search", verb: messages.message("searched") }),
    running: () => ({ kind: "search", verb: messages.message("searching") }),
  });
  toolCard(self, OWN_READ_TOOL, {
    describe: () => ({ kind: "read", verb: messages.message("readSession") }),
    running: () => ({ kind: "read", verb: messages.message("readingSession") }),
  });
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
