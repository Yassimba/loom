import { arr, bool, int, method, nullable, num, obj, oneOf, Server, SessionId, type Static, str, viewer, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { messages } from "./messages.ts";
import { beads as plugin } from "./plugin.ts";

export const TYPES = ["task", "bug", "feature", "epic", "chore", "docs", "question"] as const;

/** `you`: it waits for a person. `later`: put off, or waiting for something br does not call a blocker. */
export const Group = oneOf("you", "working", "ready", "blocked", "later", "done");
export type Group = Static<typeof Group>;

export const Bead = obj({
  id: str(),
  /** The folder that holds its `.beads`. */
  project: str(),
  title: str(),
  type: str(),
  priority: int(),
  status: str(),
  assignee: str(),
  /** The chats of Pi on it: the one that claimed it first. */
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
  /** The projects of Pi that use these beads: two can be in one repository. */
  workspaces: arr(WorkspaceId),
  hasBeads: bool(),
  /** Why br can't read them; empty when it can. */
  problem: str(),
});
export type BeadProject = Static<typeof BeadProject>;

const Linked = obj({ id: str(), title: str(), status: str() });
export const Detail = obj({
  description: str(),
  acceptance: str(),
  design: str(),
  notes: str(),
  closeReason: str(),
  updatedAt: str(),
  parents: arr(Linked),
  blockers: arr(Linked),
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
  /** Whether br is on this computer. `unsupported`: it is not, and Pi can't install it here. */
  program: oneOf("unknown", "ready", "missing", "unsupported"),
  projects: arr(BeadProject),
  beads: arr(Bead),
  readAt: num(),
};
export const Snapshot = obj(STATE);
export type Snapshot = Static<typeof Snapshot>;

/** For owners alone: it runs br in the folders of their projects. */
export const Beads = plugin.remote("beads", {
  version: 1,
  params: {},
  hostAddress: () => Server(),
  admission: obj({}),
  state: STATE,
  methods: {
    /** Reads the projects whose beads changed. */
    refresh: method(obj({})),
    install: method(obj({})),
    /** Makes a `.beads` folder. */
    setUp: method(obj({ project: Folder })),
    show: method(obj(ONE), Detail),
    create: method(obj({ project: Folder, title: Title, description: Text, type: oneOf(...TYPES), priority: Priority }), obj({ id: str() })),
    /** Refused when the bead changed after `updatedAt`. */
    edit: method(obj({ ...ONE, updatedAt: str({ max: 100 }), title: Title, description: Text, acceptance: Text, priority: Priority })),
    comment: method(obj({ ...ONE, text: str({ min: 1, max: 50_000 }) })),
    /** Comments, and gives a bead that waited for a person back to the agents. */
    answer: method(obj({ ...ONE, text: str({ min: 1, max: 50_000 }) })),
    close: method(obj(ONE)),
    reopen: method(obj(ONE)),
    /** Takes it from whoever works on it. */
    unclaim: method(obj(ONE)),
    /** Puts a chat on it beside who is there, or takes one off. This tells the chat nothing. */
    assign: method(obj({ ...ONE, session: SessionId, on: bool() })),
    /** Claims it for a chat and tells that chat to work on it: a new one without `session`. */
    start: method(obj({ ...ONE, session: nullable(SessionId) }), obj({ session: SessionId })),
  },
});

/** The page, and what gives it an address: one thing in Pi. */
export const PageView = plugin.view("page");
export const PageKind = plugin.thing("page", {
  version: 1,
  ticks: { read: { label: messages.message("tickRead"), gives: [], atLeast: viewer } },
  input: obj({}),
  seed: { name: "Beads", input: {} },
});

export const Projects = plugin.selection("projects", { kinds: [Project], depth: "everything", sort: [{ by: "name", dir: "asc" }] });
