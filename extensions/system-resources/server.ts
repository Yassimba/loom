import { defineFacet } from "@earendil-works/pi-roam/v1";
import { admitOwner } from "@earendil-works/pi-roam/v1/server";
import { type Programs, type Reading, SystemResources } from "./contract.ts";
import { remember } from "./src/history.ts";
import { readPrograms, readResources } from "./src/measure.ts";

export default defineFacet((host) => {
  host.serve(
    SystemResources,
    (_params, _principal, _admitted, self) => {
      const readings = self.writable<Reading[]>([]);
      const programs = self.writable<Programs>({ cpu: [], memory: [] });
      return {
        readings: self.derive([readings], ([now]) => now),
        programs: self.derive([programs], ([now]) => now),
        async refresh({ details }) {
          const [now, busy] = await Promise.all([readResources(details), details ? readPrograms() : undefined]);
          readings.set(remember(readings.value, now));
          if (busy) programs.set(busy);
          return null;
        },
      };
    },
    { admit: admitOwner },
  );
});
