// What a card and the pane ask of the session's worker. Only for people who may message the agent: it runs programs.
import { arr, bool, int, lit, method, obj, opt, Session, SessionId, type Static, str, union } from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { projections } from "./plugin.ts";

export const Id = str({ min: 1, max: 200 });
export const Revision = str({ min: 1, max: 300 });
export const Picked = str({ max: 1000 });

const Listed = obj({
  id: str(),
  title: str(),
  about: str(),
  /** The repository has its own definition of it. The others are offered by Projections. */
  isOwn: bool(),
  /** It runs code of the repository, so a person must allow it. */
  runsCode: bool(),
  /** Why it can't be drawn yet. */
  problem: opt(str()),
});
export type Listed = Static<typeof Listed>;

/** `old`: the version that is there, but can't be shown in Pi. */
const NoProgram = obj({ kind: lit("noProgram"), old: opt(str()), canInstall: bool() });
const List = union([obj({ kind: lit("list"), drawings: arr(Listed), isOld: bool() }), NoProgram, obj({ kind: lit("noRepository") })]);
export type List = Static<typeof List>;

/** How many items of a drawing a comparison marks. */
const Changes = obj({ added: int(), removed: int(), modified: int() });
export type Changes = Static<typeof Changes>;

/**
 * `path`: a page on the machine that the agent works on. `same` is equal for two pages that show the same. `isOld`: it is
 * from the last time, so ask again without `old` whether it is still right.
 */
const Drawn = union([
  obj({ kind: lit("drawn"), machine: str(), path: str(), same: str(), changes: opt(Changes), isOld: opt(bool()) }),
  obj({ kind: lit("runsCode") }),
  NoProgram,
]);
export type Drawn = Static<typeof Drawn>;

export const Draw = obj({
  conversation: ConversationKey,
  id: Id,
  before: opt(Revision),
  after: opt(Revision),
  /** Someone pressed Run: the code of the repository may run for this drawing. */
  run: bool(),
  /** Also when nothing seems to have changed since the last time. */
  again: bool(),
  /** What is there from before the last change will do. */
  old: bool(),
});

export const Helper = projections.remote("helper", {
  version: 1,
  params: { session: SessionId },
  hostAddress: ({ session }) => Session({ session }),
  admission: obj({}),
  state: {},
  methods: {
    list: method(obj({ conversation: ConversationKey, old: bool() }), List),
    draw: method(Draw, Drawn),
    install: method(obj({ conversation: ConversationKey }), obj({})),
  },
  ticks: { send: { gives: ["list", "draw", "install"] } },
});
