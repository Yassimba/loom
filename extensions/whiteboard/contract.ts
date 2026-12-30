import {
  anyOf,
  arr,
  attention,
  type Brand,
  bool,
  Caller,
  editor,
  type IdOf,
  int,
  listOf,
  lit,
  method,
  nullable,
  num,
  obj,
  oneOf,
  participant,
  Server,
  SessionId,
  type Static,
  str,
  union,
  unread,
  viewer,
  WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ReadAt, SessionSummary, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { messages } from "./messages.ts";
import { whiteboard } from "./plugin.ts";

/** One message to the server holds 1 MB at most: elements and images travel in parts below that. */
export const PART_MAX = 400_000;
export const ELEMENT_MAX = 300_000;
export const PER_CALL = 500;

const Id = str({ min: 1, max: 64 });

/**
 * An Excalidraw element. `data` is the element as JSON; its version and nonce stand apart because they decide which of
 * two edits wins.
 */
export const Row = obj({ id: Id, version: int(), nonce: int(), data: str() });
export type Row = Static<typeof Row>;

const coordinate = num({ min: -1e9, max: 1e9 });
export const Region = obj({ x: coordinate, y: coordinate, width: num({ min: 0, max: 2e9 }), height: num({ min: 0, max: 2e9 }) });
export type Region = Static<typeof Region>;

/** One open view of a board: a page makes a new id each time it opens one. */
export type TabId = Brand<string, "yassimba.whiteboard.tab">;
export const TabId = str<TabId>({ min: 1, max: 64 });

export const Here = obj({ tab: TabId, by: Caller, name: str() });
export type Here = Static<typeof Here>;

/** What someone who has the board open looks at now. */
export const Looking = obj({ name: str(), view: Region, selected: arr(Id) });
export type Looking = Static<typeof Looking>;

/** What a view shows the others as it happens. Never stored. */
export const Move = obj({
  /** `null` until the person's pointer was on the board. */
  pointer: nullable(obj({ x: coordinate, y: coordinate })),
  laser: bool(),
  down: bool(),
  selected: arr(Id, { max: PER_CALL }),
  view: Region,
});
export type Move = Static<typeof Move>;

export const Live = union([
  obj({ kind: lit("move"), tab: TabId, move: Move }),
  /** The agent works at this point of the board. */
  obj({ kind: lit("agent"), x: coordinate, y: coordinate }),
  /** The agent wants a picture of `region`, from the view `tab`. */
  obj({ kind: lit("picture"), tab: TabId, request: str(), region: Region }),
]);
export type Live = Static<typeof Live>;

/** The formats Excalidraw takes. An SVG shows as an image, where its scripts never run. */
export const ImageType = oneOf("image/png", "image/jpeg", "image/svg+xml", "image/gif", "image/webp", "image/bmp", "image/x-icon", "image/avif", "image/jfif");
export const PARTS_MAX = 20;
/** One part of an image's data URL. */
export const FilePart = obj({
  id: Id,
  type: ImageType,
  part: int({ min: 0, max: PARTS_MAX - 1 }),
  parts: int({ min: 1, max: PARTS_MAX }),
  data: str({ max: PART_MAX }),
});
export type FilePart = Static<typeof FilePart>;

export const TASK_MAX = 10_000;
/** An item a person starts a session for, with its task as that person read it. */
export const Planned = obj({ id: Id, task: str({ min: 1, max: TASK_MAX }) });
export type Planned = Static<typeof Planned>;

export const BoardView = whiteboard.view("board");

export const BoardKind = whiteboard.thing("board", {
  version: 1,
  make: { atLeast: editor },
  state: {
    /** Every element, also the erased ones that someone may still bring back with undo. */
    elements: listOf(Row),
    here: arr(Here),
  },
  events: { live: Live },
  methods: {
    readElements: method(obj({}), arr(Row)),
    /** One part of an image; `null` while it is not here yet. */
    file: method(obj({ id: Id, part: int({ min: 0 }) }), nullable(FilePart)),
    /** A picture of `region` as base64 JPEG, drawn by a page that has the board open; `null` when none does. */
    picture: method(obj({ region: Region }), nullable(str())),
    /** What the people here look at, who moved last first. */
    looking: method(obj({}), arr(Looking)),
    /** Writes elements; answers the ids that won over what the board had. */
    put: method(obj({ elements: arr(str({ max: ELEMENT_MAX }), { min: 1, max: PER_CALL }) }), arr(str())),
    putFile: method(FilePart),
    /** Those of `ids` that are no session of this Pi. */
    notSessions: method(obj({ ids: arr(SessionId, { max: PER_CALL }) }), arr(SessionId)),
    /** Starts a session for each of `items` that still waits, as the caller. */
    start: method(obj({ items: arr(Planned, { min: 1, max: 20 }) })),
    pictured: method(obj({ request: str(), data: nullable(str({ max: 900_000 })) })),
  },
  ticks: {
    read: { label: messages.message("look"), gives: ["elements", "here", "live", "readElements", "file", "picture", "looking"], atLeast: viewer },
    draw: { label: messages.message("draw"), gives: ["read", "put", "putFile", "notSessions", "start", "pictured"], atLeast: participant },
  },
  input: obj({}),
});

/** Every whiteboard the reader may open, the last one worked on first. */
export const RecentBoards = whiteboard.selection("recent", { kinds: [BoardKind], depth: "everything", sort: [{ by: "touchedAt", dir: "desc" }] });

/** The sessions that failed or have an answer the reader has not read, the last one first. */
export const StoppedSessions = whiteboard.selection("stopped-sessions", {
  kinds: [SessionWorkspace],
  depth: "everything",
  where: anyOf(attention("failed"), unread(ReadAt, SessionSummary.field("answeredAt"))),
  sort: [{ by: "touchedAt", dir: "desc" }],
});

export type BoardId = IdOf<typeof BoardKind>;
export const BoardId = str<BoardId>();

/** Held by each open view of a board, which lists it in `here`. */
export const Viewer = whiteboard.remote("viewer", {
  version: 1,
  params: { workspace: WorkspaceId, board: BoardId, tab: TabId },
  hostAddress: () => Server(),
  admission: obj({}),
  methods: { move: method(Move) },
});
