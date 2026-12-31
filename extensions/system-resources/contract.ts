import { arr, bool, method, nul, num, obj, Server, type Static, str, union } from "@earendil-works/pi-roam/v1";
import { systemResourcesPlugin } from "./plugin.ts";

/** Sizes are in bytes, and `cpu` is a percentage of the whole computer. */
const ReadingSchema = obj({
  at: num(),
  cpu: num(),
  memory: obj({ used: num(), total: num() }),
  swapUsed: num(),
  disk: obj({ used: num(), total: num() }),
  /** Bytes per second. `null`: there is no network, or no speed yet. */
  network: union([obj({ down: num(), up: num() }), nul()]),
});
export type Reading = Static<typeof ReadingSchema>;

const ProgramSchema = obj({ name: str(), cpu: num(), memory: num() });
export type Program = Static<typeof ProgramSchema>;

export const SystemResources = systemResourcesPlugin.remote("system-resources", {
  version: 1,
  params: {},
  hostAddress: () => Server(),
  admission: obj({}),
  state: { computer: str(), readings: arr(ReadingSchema), programs: arr(ProgramSchema) },
  methods: { refresh: method(obj({ programs: bool() })) },
});
