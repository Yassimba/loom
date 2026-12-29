import { arr, EpochMs, int, lit, method, obj, oneOf, opt, PersonId, Server, SessionId, str } from "@earendil-works/pi-roam/v1";
import { sessionSearch as plugin } from "./plugin.ts";

export const SEARCH_TOOL = "search_sessions";
export const SearchArgs = {
  queries: arr(str({ min: 1, max: 200 }), { min: 1, max: 3 }),
  limit: opt(int({ min: 1, max: 20 })),
};
export const SearchAnswer = obj({
  matches: arr(
    obj({
      session: SessionId,
      /** An archived session has no name here. */
      name: opt(str()),
      archived: opt(lit(true)),
      entry: int(),
      role: oneOf("user", "assistant"),
      at: EpochMs,
      question: opt(str()),
      text: str(),
    }),
  ),
});

/** What the tool asks of the server: `by` is the person whose message the agent works on. */
export const AgentSearch = plugin.remote("agents", {
  version: 1,
  params: {},
  hostAddress: () => Server(),
  admission: obj({ session: SessionId }),
  methods: { search: method(obj({ by: PersonId, ...SearchArgs }), SearchAnswer) },
});
