// What the pane asks of the session's worker. Only for people who may message the agent: it spends tokens and changes files.
import { arr, bool, int, lit, method, obj, opt, Session, SessionId, type Static, str, union } from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { RepoPath, VcsRange } from "@earendil-works/pi-roam/v1/vcs";
import { codeView } from "./plugin.ts";

/** The most characters of a file that can be edited or explained. */
export const TEXT_MAX = 512 * 1024;
const Text = str({ max: TEXT_MAX });
const At = { conversation: ConversationKey, path: RepoPath };
/** Both from 0, the column in UTF-16 units. */
const Spot = { line: int({ min: 0 }), column: int({ min: 0 }) };

/** `path`: in full. `line`: from 1. */
const Place = obj({ path: str(), line: int(), text: str() });
export type Place = Static<typeof Place>;
const Want = union([lit("type"), lit("definition"), lit("references")]);
export type Want = Static<typeof Want>;
const Looked = union([
  obj({ kind: lit("type"), text: str() }),
  obj({ kind: lit("places"), places: arr(Place) }),
  obj({ kind: lit("noServer"), install: str() }),
  obj({ kind: lit("noLanguage") }),
]);
export type Looked = Static<typeof Looked>;

export const Helper = codeView.remote("helper", {
  version: 1,
  params: { session: SessionId },
  hostAddress: ({ session }) => Session({ session }),
  admission: obj({}),
  state: {},
  methods: {
    /** Which files to read first. None when there are too few or too many to order. */
    order: method(obj({ conversation: ConversationKey, range: VcsRange }), obj({ order: opt(obj({ paths: arr(str()), muted: arr(str()) })) })),
    explain: method(obj({ ...At, lines: Text, question: opt(str({ max: 4000 })) }), obj({ text: str() })),
    /** Writes only while the file still holds `was`, and only one that is not committed. */
    save: method(obj({ ...At, was: Text, text: Text }), obj({ kind: union([lit("saved"), lit("changedMeanwhile")]) })),
    /** All files of the repository that git does not ignore. */
    files: method(obj({ conversation: ConversationKey }), obj({ paths: arr(str()), cut: bool() })),
    look: method(obj({ ...At, ...Spot, want: Want }), Looked),
  },
  ticks: { send: { gives: ["order", "explain", "save", "files", "look"] } },
});
