import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { pageHold, useMe } from "@earendil-works/pi-roam/v1/web";
import { messages } from "./messages.ts";
import { Monitor } from "./monitor.tsx";

export default defineFacet((_host, self) => {
  self.contribute(Translations, messages.translations);
  pageHold(self, OwnerMonitor);
});

function OwnerMonitor() {
  const me = useMe();
  return me?.kind === "person" && me.owner ? <Monitor /> : null;
}
