// The pull requests that Threads keeps of a chat. Threads is not a package that Loom can import from, so this names the same data
// (`contract.ts` there). Without Threads there is nothing to read.

import { EpochMs, int, listOf, obj, oneOf, plugin, Server, SessionId, type Static, str } from "@earendil-works/pi-roam/v1";

const Pull = obj({
  url: str(),
  repo: str(),
  number: int({ min: 1 }),
  title: str(),
  state: oneOf("open", "draft", "merged", "closed"),
  syncedAt: EpochMs,
});
export type Pull = Static<typeof Pull>;

export const SessionPulls = plugin("dbachelder.threads").remote("pulls", {
  version: 1,
  params: { session: SessionId },
  hostAddress: () => Server(),
  admission: obj({}),
  state: { pulls: listOf(Pull) },
  methods: {},
});
