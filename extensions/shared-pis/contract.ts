import {
  arr,
  bool,
  bytes,
  described,
  EpochMs,
  int,
  lit,
  map,
  method,
  nul,
  obj,
  oneOf,
  opt,
  PersonId,
  Server,
  SessionId,
  type Static,
  str,
  union,
} from "@earendil-works/pi-roam/v1";
import { ConversationKey, toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { defineMentionType } from "@earendil-works/pi-roam/v1/mentions";
import type { EntryId } from "@earendil-works/pi-roam/v1/worker";
import { sharedPis as plugin } from "./plugin.ts";

const RemoteSession = obj({
  session: str(),
  name: str(),
  project: union([obj({ id: str(), name: str() }), nul()]),
  touchedAt: EpochMs,
  attention: oneOf("failed", "needs-you", "none", "working"),
  repo: union([str(), nul()]),
});
export type RemoteSession = Static<typeof RemoteSession>;

export const SharedPi = obj({
  pi: str(),
  owner: str(),
  status: oneOf("connecting", "online", "offline", "failed"),
  sessions: arr(RemoteSession),
});
export type SharedPi = Static<typeof SharedPi>;

export const Id = str({ min: 1, max: 100, pattern: "^[\\w-]+$" });
export const SharedSession = obj({ pi: Id, session: Id });
export type SharedSession = Static<typeof SharedSession>;

export const SharedSessionMention = defineMentionType(plugin.id("session"), SharedSession);

export const SHARED_PIS_SWITCHES = ["list", "search", "read", "rename"] as const;
export const SharedPisTools = plugin.thing("shared-pis", toolSwitches(SHARED_PIS_SWITCHES, "Shared sessions"));

export const Entry = int<EntryId>({ min: 1 });
const role = oneOf("user", "assistant");
const project = opt(described(lit("this"), "`this`: only sessions on the same git repository as yours."));
export const ListArgs = { project };
export const SearchArgs = { query: str({ min: 1, max: 200 }), pi: opt(str({ min: 1, max: 100 })), limit: opt(int({ min: 1, max: 50 })), project };
export const ReadArgs = {
  pi: str({ min: 1, max: 100 }),
  session: SessionId,
  conversation: opt(ConversationKey),
  before: opt(Entry),
  limit: opt(
    described(
      int({ min: 1, max: 100 }),
      "Maximum messages with text. Default: 30. Entries with only tool calls are not counted. If the answer has `before`, there are older ones.",
    ),
  ),
};

export const SearchAnswer = obj({
  hits: arr(
    obj({
      pi: str(),
      owner: str(),
      session: SessionId,
      conversation: ConversationKey,
      name: str(),
      entry: Entry,
      role,
      at: EpochMs,
      snippet: str(),
    }),
  ),
  failed: arr(obj({ owner: str(), why: str() })),
});
export const ReadAnswer = obj({
  entries: arr(obj({ entry: Entry, role, author: opt(str()), text: str(), tools: opt(arr(str())) })),
  before: opt(Entry),
  truncated: bool(),
});
export type ReadAnswer = Static<typeof ReadAnswer>;

export const SharedPis = plugin.remote("page", {
  version: 1,
  params: {},
  hostAddress: () => Server(),
  admission: obj({}),
  state: {
    pis: arr(SharedPi),
    places: map(Id),
    repos: map(str()),
  },
  methods: { look: method() },
});

export const Tunnel = plugin.remote("tunnel", {
  version: 1,
  params: { pi: Id, page: Id },
  hostAddress: () => Server(),
  admission: obj({}),
  methods: { send: method(bytes()), receive: method(undefined, arr(bytes())) },
});

export const RenameArgs = { pi: str({ min: 1, max: 100 }), name: str({ min: 1, max: 60 }) };

const by = PersonId;
export const AgentSharedPis = plugin.remote("agents", {
  version: 1,
  params: {},
  hostAddress: () => Server(),
  admission: obj({ session: SessionId }),
  methods: {
    list: method(obj({ by, ...ListArgs }), arr(SharedPi)),
    search: method(obj({ by, ...SearchArgs }), SearchAnswer),
    read: method(obj({ by, ...ReadArgs }), ReadAnswer),
    rename: method(obj({ by, ...RenameArgs }), arr(SharedPi)),
  },
});

export const OWN_SEARCH_TOOL = "search_sessions";
export const OwnSearchArgs = {
  queries: arr(str({ min: 1, max: 200 }), { min: 1, max: 3 }),
  limit: opt(int({ min: 1, max: 20 })),
  session: opt(described(SessionId, "Search only this session.")),
};
const foundAt = { session: SessionId, name: opt(str()), archived: opt(lit(true)), entry: Entry, at: EpochMs };
export const OwnSearchAnswer = obj({
  matches: arr(obj({ ...foundAt, role, question: opt(str()), text: str() })),
  others: arr(obj({ ...foundAt, about: str() })),
});

export const OWN_READ_TOOL = "read_session";
export const OwnReadArgs = { session: SessionId, entry: Entry };
export const OwnReadAnswer = obj({ entries: arr(obj({ entry: Entry, role, at: EpochMs, text: str() })) });

export const OwnSearch = plugin.remote("own-search", {
  version: 1,
  params: {},
  hostAddress: () => Server(),
  admission: obj({ session: SessionId }),
  methods: {
    search: method(obj({ by, ...OwnSearchArgs }), OwnSearchAnswer),
    read: method(obj({ by, ...OwnReadArgs }), OwnReadAnswer),
  },
});
