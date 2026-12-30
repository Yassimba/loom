import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { type Command, command, pageHold, type RouteShape, TaskAltIcon, thingPage, useCommand } from "@earendil-works/pi-roam/v1/web";
import { CodingRailRows, CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { mentionType } from "@earendil-works/pi-roam/v1/web/mentions";
import { composerPart, SessionParts, type SideCommandsProps, sidePart } from "@earendil-works/pi-roam/v1/web/transcript";
import { BeadSource, BeadsPane, ChatBead } from "./chat.tsx";
import { PageKind, PageView } from "./contract.ts";
import { BeadsPaneToken } from "./contract.web.ts";
import { BeadMention } from "./mention.ts";
import { messages } from "./messages.ts";
import { BeadsCommand, BeadsLink, BeadsPage, OpenBeads, OwnRow } from "./page.tsx";
import { beads as plugin } from "./plugin.ts";

/** The pane's piece of the address: the bead that is open. */
const beadRoute: RouteShape<string | undefined> = {
  parse: ([id, ...inner]) => ({ value: id, inner }),
  format: (id) => (id === undefined ? [] : [id]),
};
const Show: Command = { id: plugin.id("show"), title: messages.message("commandShow"), icon: TaskAltIcon };

function PaneCommands({ open }: SideCommandsProps<string | undefined>) {
  useCommand(Show, () => open(undefined));
  return null;
}

export default defineFacet((_host, self) => {
  self.contribute(Translations, messages.translations);
  self.contribute(CodingRailSections, [{ slot: "header", part: plugin.id("page"), order: 5, component: BeadsLink }]);
  self.contribute(CodingRailRows, [{ kind: PageKind.name, icon: OwnRow }]);
  thingPage(self, PageKind, {
    title: messages.message("title"),
    icon: TaskAltIcon,
    views: [{ id: PageView, title: messages.message("title"), area: "main", component: BeadsPage }],
    face: { share: false, manage: [] },
  });
  command(self, Show);
  command(self, OpenBeads);
  pageHold(self, BeadsCommand);
  self.contribute(SessionParts, [
    sidePart({
      token: BeadsPaneToken,
      title: messages.message("title"),
      icon: TaskAltIcon,
      component: BeadsPane,
      route: beadRoute,
      commands: PaneCommands,
      // Drawn anew it would drop the search and a text that is not sent yet.
      keepMounted: true,
    }),
  ]);
  composerPart(self, { slot: "below", part: plugin.id("chat"), component: ChatBead });
  mentionType(self, BeadMention, {
    title: messages.message("mentionTitle"),
    icon: TaskAltIcon,
    source: BeadSource,
    open: ({ id }) => ({ kind: "side", show: (side) => side.open(BeadsPaneToken, id) }),
    describe: () => messages.message("mentionOne"),
    dragText: ({ id }) => id,
  });
});
