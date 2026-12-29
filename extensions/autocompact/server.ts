import { type FacetHost, obj, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { loom } from "../../plugin.ts";
import { AutocompactKind, Budget } from "../../tui/src/roam/autocompact-kind.ts";

const Kept = loom.thingValue(AutocompactKind, "autocompact-budget", { version: 1, schema: obj({ tokens: Budget }), empty: { tokens: null } });

/** Keeps the auto-compact budget. */
export function serveAutocompact(host: FacetHost<PiRoamPrincipal>) {
  thingServer(host, AutocompactKind, {
    values: [Kept],
    implement: ({ thing, self }) => {
      const kept = Kept.at(self, thing);
      return {
        tokens: () => self.derive([kept.value], ([{ tokens }]) => tokens),
        set: ({ tokens }, ctx) => kept.update(() => ({ tokens }), ctx),
      };
    },
  });
}
