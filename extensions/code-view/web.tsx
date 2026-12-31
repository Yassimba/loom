import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { CodeIcon, command } from "@earendil-works/pi-roam/v1/web";
import { SessionParts, sidePart } from "@earendil-works/pi-roam/v1/web/transcript";
import { cardParts } from "./cards.tsx";
import { PaneToken } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { paneRoute } from "./own.web.ts";
import { GoToFile, Pane, PaneCommands } from "./pane.tsx";

export default defineFacet((host, self) => {
  // They show only while GenUI is on: it draws them.
  cardParts.setup(host, self);
  self.contribute(Translations, messages.translations);
  command(self, GoToFile);
  self.contribute(SessionParts, [
    sidePart({ token: PaneToken, title: messages.message("title"), icon: CodeIcon, component: Pane, route: paneRoute, commands: PaneCommands }),
  ]);
});
