import { defineFacet } from "@earendil-works/pi-roam/v1";
import { serveMarks } from "@earendil-works/pi-roam/v1/server";
import { Preferences } from "@earendil-works/pi-roam/v1/server/preferences";
import { LeftUnread, ModelMemory } from "./own.ts";

export default defineFacet((host, self) => {
  serveMarks(host, [LeftUnread]);
  self.contribute(Preferences, [ModelMemory]);
});
