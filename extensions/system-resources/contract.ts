import { arr, bool, method, nul, num, obj, Server, type Static, str, union } from "@earendil-works/pi-roam/v1";
import { systemResourcesPlugin } from "./plugin.ts";

const AmountSchema = obj({ used: num(), total: num() });

/** Sizes are in bytes, and `cpu` is a percentage of the whole computer. */
const ReadingSchema = obj({
  at: num(),
  cpu: num(),
  memory: AmountSchema,
  disk: AmountSchema,
  /** Bytes per second. `null`: there is no network. */
  network: union([obj({ down: num(), up: num() }), nul()]),
});
export type Reading = Static<typeof ReadingSchema>;

const ProgramSchema = obj({ name: str(), used: num() });
export type Program = Static<typeof ProgramSchema>;

/** What takes the most of each: a percentage of the whole computer for `cpu`, bytes for `memory`. */
const ProgramsSchema = obj({ cpu: arr(ProgramSchema), memory: arr(ProgramSchema) });
export type Programs = Static<typeof ProgramsSchema>;

export const SystemResources = systemResourcesPlugin.remote("system-resources", {
  version: 1,
  params: {},
  hostAddress: () => Server(),
  admission: obj({}),
  state: { readings: arr(ReadingSchema), programs: ProgramsSchema },
  /** `details`: someone looks at the numbers, so measure the programs too, and the rest more often. */
  methods: { refresh: method(obj({ details: bool() })) },
});
