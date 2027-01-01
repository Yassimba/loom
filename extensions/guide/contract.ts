import { arr, bool, nul, obj, PersonId, PluginSourceKey, Server, str, union, viewer } from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { guide } from "./plugin.ts";

export const Progress = guide.preference("progress", {
  version: 1,
  schema: obj({ done: arr(str({ max: 100 })), seen: union([arr(str({ max: 100 })), nul()]) }),
  default: { done: [], seen: null },
});

/** The version whose line under the message box the owner put off. */
export const PutOff = guide.preference("put-off", { version: 1, schema: str({ max: 100 }), default: "" });

const Releases = arr(obj({ version: str(), bigger: arr(str()), smaller: arr(str()) }));

export const Loom = guide.remote("loom", {
  version: 1,
  params: {},
  hostAddress: () => Server(),
  admission: obj({ person: PersonId }),
  state: {
    version: str(),
    parts: arr(obj({ name: str(), title: str(), on: bool() })),
    releases: Releases,
    /** A newer version that is out. */
    newer: union([nul(), obj({ from: str(), version: str(), source: PluginSourceKey, changes: Releases })]),
  },
});

export const PageView = guide.view("page");
export const PageKind = guide.thing("page", {
  version: 1,
  ticks: { read: { label: messages.message("tickRead"), gives: [], atLeast: viewer } },
  input: obj({}),
  seed: { name: "Loom guide", input: {} },
});
