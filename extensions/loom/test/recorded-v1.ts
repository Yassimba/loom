// Stands in for Pi Roam's v1 and Chord's plugins while stored.test.ts loads the plugins, and records every format they store.
import { resolve } from "node:path";
import * as v1 from "@earendil-works/pi-roam/v1";

export * from "@earendil-works/pi-roam/v1";

type Shape = { readonly schema: v1.Schema };
type Stored = { readonly name: string; readonly version: number; readonly fingerprint: string };
/** By name, then by version. */
export const stored: Record<string, Record<string, string>> = {};

function record({ name, version, fingerprint }: Stored) {
  stored[name] ??= {};
  stored[name][version] = fingerprint;
}

// Roam gives a fingerprint to documents, but not to these.
const recordSchema = (name: string, { schema, version }: Shape & { readonly version: number }) =>
  record({ name, version, fingerprint: v1.plugin("loom.stored").document("shape", { version: 1, schema, initial: () => null as never }).fingerprint });

export const plugin = ((name: string) => {
  const made = v1.plugin(name);
  const wrapped = {
    table: (...args: Parameters<typeof made.table>) => {
      const table = made.table(...args);
      record(table);
      return table;
    },
    document: (...args: Parameters<typeof made.document>) => {
      const document = made.document(...args);
      if (document.persist) record(document);
      return document;
    },
    request: (...args: Parameters<typeof made.request>) => {
      const request = made.request(...args);
      record(request);
      return request;
    },
    thingValue: (...args: Parameters<typeof made.thingValue>) => {
      recordSchema(made.id(args[1]), args[2] as Shape & { version: number });
      return made.thingValue(...args);
    },
    preference: (...args: Parameters<typeof made.preference>) => {
      recordSchema(made.id(args[0]), args[1]);
      return made.preference(...args);
    },
    thing: (...args: Parameters<typeof made.thing>) => {
      const { summary } = args[1] as { summary?: Shape & { version: number } };
      if (summary) recordSchema(`${made.id(args[0])} summary`, summary);
      return made.thing(...args);
    },
  };
  return { ...made, ...wrapped };
}) as typeof v1.plugin;

// Chord's own works only inside Pi Roam. Loom's worker reads a file through it while it loads.
export const pluginFile = (path: string) => resolve(import.meta.dirname, "..", path);

export const evolveTable = ((...args: Parameters<typeof v1.evolveTable>) => {
  const table = v1.evolveTable(...args);
  record(table);
  return table;
}) as typeof v1.evolveTable;
