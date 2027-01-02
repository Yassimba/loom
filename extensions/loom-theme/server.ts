import { defineFacet } from "@earendil-works/pi-roam/v1";
import { serveMarks, serveSelections } from "@earendil-works/pi-roam/v1/server";
import { Preferences } from "@earendil-works/pi-roam/v1/server/preferences";
import { LeftUnread, ModelMemory, Projects } from "./own.ts";

export default defineFacet((host, self) => {
  serveMarks(host, [LeftUnread]);
  serveSelections(host, [Projects]);
  self.contribute(Preferences, [ModelMemory]);
});
