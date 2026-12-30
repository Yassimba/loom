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
  /** The project it is in; `null` outside one. */
  project: union([obj({ id: str(), name: str() }), nul()]),
  touchedAt: EpochMs,
  attention: oneOf("failed", "needs-you", "none", "working"),
  /** The repository its folder is in (see `repoOf`); `null` for none, or while unknown. */
  repo: union([str(), nul()]),
});
export type RemoteSession = Static<typeof RemoteSession>;

/** A Pi someone shares with this Pi's owner, and the sessions the owner may see there. */
export const SharedPi = obj({
  pi: str(),
  /** Whose Pi it is: the name the owner gave it here, else the one there, else its computer's. */
  owner: str(),
  status: oneOf("connecting", "online", "offline", "failed"),
  sessions: arr(RemoteSession),
});
export type SharedPi = Static<typeof SharedPi>;

/** A part of an address, of this Pi or another. */
export const Id = str({ min: 1, max: 100, pattern: "^[\\w-]+$" });
/** One session on a shared Pi, as `@` names it. */
export const SharedSession = obj({ pi: Id, session: Id });
export type SharedSession = Static<typeof SharedSession>;

export const SharedSessionMention = defineMentionType(plugin.id("session"), SharedSession);

export const SHARED_PIS_SWITCHES = ["list", "search", "read", "rename"] as const;
/** The agent tools. A place switches each on or off, as Roam's own. */
export const SharedPisTools = plugin.thing("shared-pis", toolSwitches(SHARED_PIS_SWITCHES, "Shared sessions"));

export const Entry = int<EntryId>({ min: 1 });
const project = opt(described(lit("this"), "`this`: only sessions on the same git repository as this session, whoever has it and whatever they call it."));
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
      "The most messages with text, 30 if left out. Entries with only tool calls come on top. If you get fewer and there is a `before`, older ones follow.",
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
      role: oneOf("user", "assistant"),
      at: EpochMs,
      snippet: str(),
    }),
  ),
  /** The Pis that could not be searched, or not in full, and why. */
  failed: arr(obj({ owner: str(), why: str() })),
});
export const ReadAnswer = obj({
  /** `tools`: the tools an answer called, by name. */
  entries: arr(obj({ entry: Entry, role: oneOf("user", "assistant"), author: opt(str()), text: str(), tools: opt(arr(str())) })),
  /** Pass as `before` for the entries above these. */
  before: opt(Entry),
  truncated: bool(),
});
export type ReadAnswer = Static<typeof ReadAnswer>;

/** The shared Pis, for the owner's own page only: they are read with the owner's sign-in. */
export const SharedPis = plugin.remote("page", {
  version: 1,
  params: {},
  hostAddress: () => Server(),
  admission: obj({}),
  state: {
    pis: arr(SharedPi),
    /** Which Pi each place there is on, by the place's id. None of them is a place of this Pi. */
    places: map(Id),
    /** The repository of each project of this Pi that has one, by the project's id. */
    repos: map(str()),
  },
});

/**
 * A page's own connection to a shared Pi, carried in the page's connection to this one: the page never gets the sign-in.
 * `page` tells the pages apart.
 */
export const Tunnel = plugin.remote("tunnel", {
  version: 1,
  params: { pi: Id, page: Id },
  hostAddress: () => Server(),
  admission: obj({}),
  methods: { send: method(bytes()), receive: method(undefined, arr(bytes())) },
});

export const RenameArgs = { pi: str({ min: 1, max: 100 }), name: str({ min: 1, max: 60 }) };

/** What the tools ask of the server. `by` is the person whose message the agent works on. */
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
