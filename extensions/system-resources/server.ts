import { hostname } from "node:os";
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { admitOwner } from "@earendil-works/pi-roam/v1/server";
import { type Program, type Reading, SystemResources } from "./contract.ts";
import { readPrograms, readResources } from "./src/measure.ts";

/** Three minutes, at the pace of the page. */
const KEPT = 60;

export default defineFacet((host) => {
  host.serve(
    SystemResources,
    (_params, _principal, _admitted, self) => {
      const readings = self.writable<Reading[]>([]);
      const programs = self.writable<Program[]>([]);
      return {
        computer: self.derive([], () => hostname().replace(/\..*/, "")),
        readings: self.derive([readings], ([now]) => now),
        programs: self.derive([programs], ([now]) => now),
        async refresh(asked) {
          const [reading, busy] = await Promise.all([readResources(), asked.programs ? readPrograms() : undefined]);
          const known = readings.value;
          if (known.at(-1)?.at !== reading.at) readings.set([...known, reading].slice(-KEPT));
          if (busy) programs.set(busy);
          return null;
        },
      };
    },
    { admit: admitOwner },
  );
});
