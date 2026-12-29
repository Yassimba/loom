import { defineFacet, obj } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { AutocompactKind, autocompact, Budget } from "../../tui/src/roam/autocompact-kind.ts";

const Kept = autocompact.thingValue(AutocompactKind, "tokens", { version: 1, schema: obj({ tokens: Budget }), empty: { tokens: null } });

// Keeps the auto-compact budget.
export default defineFacet((host) => {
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
});
