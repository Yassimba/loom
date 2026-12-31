import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { useMe } from "@earendil-works/pi-roam/v1/web";
import { composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { messages } from "./messages.ts";
import { Monitor } from "./monitor.tsx";
import { systemResourcesPlugin } from "./plugin.ts";

export default defineFacet((_host, self) => {
  self.contribute(Translations, messages.translations);
  // On a phone Pi would put this behind a "More" button, in a row that is already full.
  if (matchMedia("(width < 48rem)").matches) return;
  composerPart(self, { slot: "footer", part: systemResourcesPlugin.id("monitor"), component: OwnerMonitor });
});

function OwnerMonitor() {
  const me = useMe();
  return me?.kind === "person" && me.owner ? <Monitor /> : null;
}
