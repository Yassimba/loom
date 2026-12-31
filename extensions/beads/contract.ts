import {
  anyOf,
  arr,
  attention,
  bool,
  int,
  method,
  nullable,
  num,
  obj,
  oneOf,
  Server,
  SessionId,
  type Static,
  str,
  unread,
  viewer,
  WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { ReadAt, SessionSummary, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { messages } from "./messages.ts";
import { beads as plugin } from "./plugin.ts";

export const TYPES = ["task", "bug", "feature", "epic", "chore", "docs", "question"] as const;

/** `you`: needs a person. `later`: deferred, or not ready for a reason that br does not call a blocker. */
export const Group = oneOf("you", "working", "ready", "blocked", "later", "done");
export type Group = Static<typeof Group>;

export const Bead = obj({
  id: str(),
  /** The folder that contains `.beads`. */
  project: str(),
  title: str(),
  type: str(),
  priority: int(),
  status: str(),
  assignee: str(),
  /** The Pi chats that work on it. The one that claimed it comes first. */
  sessions: arr(str()),
  labels: arr(str()),
  blockedBy: arr(str()),
  group: Group,
  updatedAt: str(),
});
export type Bead = Static<typeof Bead>;

export const BeadProject = obj({
  folder: str(),
  name: str(),
  /** The Pi projects that use these beads. Projects in one repository share them. */
  workspaces: arr(WorkspaceId),
  hasBeads: bool(),
  /** Why br can't read the beads, or empty. */
  problem: str(),
});
export type BeadProject = Static<typeof BeadProject>;

const Linked = obj({ id: str(), title: str(), status: str() });
export const Detail = obj({
  title: str(),
  status: str(),
  description: str(),
  acceptance: str(),
  design: str(),
  notes: str(),
  closeReason: str(),
  updatedAt: str(),
  parents: arr(Linked),
  blockers: arr(Linked),
  /** What waits for it. */
  unblocks: arr(Linked),
  children: arr(Linked),
  comments: arr(obj({ author: str(), text: str(), at: str() })),
});
export type Detail = Static<typeof Detail>;

const Folder = str({ min: 1, max: 4000 });
export const BeadId = str({ min: 1, max: 200, pattern: "^[A-Za-z0-9][A-Za-z0-9._-]*$" });
const Title = str({ min: 1, max: 500 });
const Text = str({ max: 50_000 });
const Priority = int({ min: 0, max: 4 });
const ONE = { project: Folder, id: BeadId };

const STATE = {
  machine: str(),
  /** Whether br is installed. `unsupported`: it is not, and Pi can't install it on this computer. */
  program: oneOf("unknown", "ready", "missing", "unsupported"),
  projects: arr(BeadProject),
  beads: arr(Bead),
  readAt: num(),
};
export const Snapshot = obj(STATE);
export type Snapshot = Static<typeof Snapshot>;

/** Only for owners of this Pi, because it runs br in their project folders. */
export const Beads = plugin.remote("beads", {
  version: 1,
  params: {},
  hostAddress: () => Server(),
  admission: obj({}),
  state: STATE,
  methods: {
    refresh: method(obj({})),
    install: method(obj({})),
    /** Creates a `.beads` folder. */
    setUp: method(obj({ project: Folder })),
    show: method(obj(ONE), Detail),
    create: method(obj({ project: Folder, title: Title, description: Text, type: oneOf(...TYPES), priority: Priority }), obj({ id: str() })),
    /** Fails if the bead changed after `updatedAt`. */
    edit: method(obj({ ...ONE, updatedAt: str({ max: 100 }), title: Title, description: Text, acceptance: Text, priority: Priority })),
    comment: method(obj({ ...ONE, text: str({ min: 1, max: 50_000 }) })),
    /** Adds a comment and removes the `human` label, so agents can take the bead again. Also sends the text to its chat. */
    answer: method(obj({ ...ONE, text: str({ min: 1, max: 50_000 }) })),
    close: method(obj(ONE)),
    reopen: method(obj(ONE)),
    /** Removes everyone who works on it. */
    unclaim: method(obj(ONE)),
    /** Adds or removes a chat and leaves the others. The chat gets no message about it. */
    assign: method(obj({ ...ONE, session: SessionId, on: bool() })),
    /** Claims it for a chat and tells that chat to start. Makes a new chat when `session` is null. */
    start: method(obj({ ...ONE, session: nullable(SessionId) }), obj({ session: SessionId })),
    /** Tells its chat to go on. If no chat of it can, releases it and starts a new chat. */
    resume: method(obj(ONE), obj({ session: SessionId })),
  },
});

export const PageView = plugin.view("page");
export const PageKind = plugin.thing("page", {
  version: 1,
  ticks: { read: { label: messages.message("tickRead"), gives: [], atLeast: viewer } },
  input: obj({}),
  seed: { name: "Beads", input: {} },
});

export const Projects = plugin.selection("projects", { kinds: [Project], depth: "everything", sort: [{ by: "name", dir: "asc" }] });

/** The chats that work now or that the person has something to see in. */
export const LiveSessions = plugin.selection("live-sessions", {
  kinds: [SessionWorkspace],
  depth: "everything",
  where: anyOf(attention("working", "needs-you", "failed"), unread(ReadAt, SessionSummary.field("answeredAt"))),
  sort: [{ by: "touchedAt", dir: "desc" }],
});
