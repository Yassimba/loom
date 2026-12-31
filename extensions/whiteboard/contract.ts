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

/** A message to the server can hold at most 1 MB, so elements and images are sent in parts. */
export const PART_MAX = 400_000;
export const ELEMENT_MAX = 300_000;
export const PER_CALL = 500;

const Id = str({ min: 1, max: 64 });

export const Row = obj({ id: Id, version: int(), nonce: int(), data: str() });
export type Row = Static<typeof Row>;

const coordinate = num({ min: -1e9, max: 1e9 });
export const Region = obj({ x: coordinate, y: coordinate, width: num({ min: 0, max: 2e9 }), height: num({ min: 0, max: 2e9 }) });
export type Region = Static<typeof Region>;

export type TabId = Brand<string, "yassimba.whiteboard.tab">;
export const TabId = str<TabId>({ min: 1, max: 64 });

export const Here = obj({ tab: TabId, by: Caller, name: str() });
export type Here = Static<typeof Here>;

export const Looking = obj({ name: str(), view: Region, selected: arr(Id) });
export type Looking = Static<typeof Looking>;

export const Move = obj({
  pointer: nullable(obj({ x: coordinate, y: coordinate })),
  laser: bool(),
  down: bool(),
  selected: arr(Id, { max: PER_CALL }),
  view: Region,
});
export type Move = Static<typeof Move>;

export const Live = union([
  obj({ kind: lit("move"), tab: TabId, move: Move }),
  obj({ kind: lit("agent"), x: coordinate, y: coordinate }),
  obj({ kind: lit("picture"), tab: TabId, request: str(), region: Region }),
]);
export type Live = Static<typeof Live>;

/** Formats that Excalidraw accepts. An SVG is shown as an image, so its scripts never run. */
export const ImageType = oneOf("image/png", "image/jpeg", "image/svg+xml", "image/gif", "image/webp", "image/bmp", "image/x-icon", "image/avif", "image/jfif");
export const PARTS_MAX = 20;
export const FilePart = obj({
  id: Id,
  type: ImageType,
  part: int({ min: 0, max: PARTS_MAX - 1 }),
  parts: int({ min: 1, max: PARTS_MAX }),
  data: str({ max: PART_MAX }),
});
export type FilePart = Static<typeof FilePart>;

export const TASK_MAX = 10_000;
export const Planned = obj({ id: Id, task: str({ min: 1, max: TASK_MAX }) });
export type Planned = Static<typeof Planned>;

export const BoardView = whiteboard.view("board");

export const BoardKind = whiteboard.thing("board", {
  version: 1,
  make: { atLeast: editor },
  state: {
    elements: listOf(Row),
    here: arr(Here),
  },
  events: { live: Live },
  methods: {
    readElements: method(obj({}), arr(Row)),
    file: method(obj({ id: Id, part: int({ min: 0 }) }), nullable(FilePart)),
    picture: method(obj({ region: Region }), nullable(str())),
    looking: method(obj({}), arr(Looking)),
    put: method(obj({ elements: arr(str({ max: ELEMENT_MAX }), { min: 1, max: PER_CALL }) }), arr(str())),
    putFile: method(FilePart),
    notSessions: method(obj({ ids: arr(SessionId, { max: PER_CALL }) }), arr(SessionId)),
    start: method(obj({ items: arr(Planned, { min: 1, max: 20 }) })),
    pictured: method(obj({ request: str(), data: nullable(str({ max: 900_000 })) })),
  },
  ticks: {
    read: { label: messages.message("look"), gives: ["elements", "here", "live", "readElements", "file", "picture", "looking"], atLeast: viewer },
    draw: { label: messages.message("draw"), gives: ["read", "put", "putFile", "notSessions", "start", "pictured"], atLeast: participant },
  },
  input: obj({}),
});

export const RecentBoards = whiteboard.selection("recent", { kinds: [BoardKind], depth: "everything", sort: [{ by: "touchedAt", dir: "desc" }] });

export const StoppedSessions = whiteboard.selection("stopped-sessions", {
  kinds: [SessionWorkspace],
  depth: "everything",
  where: anyOf(attention("failed"), unread(ReadAt, SessionSummary.field("answeredAt"))),
  sort: [{ by: "touchedAt", dir: "desc" }],
});

export type BoardId = IdOf<typeof BoardKind>;
export const BoardId = str<BoardId>();

export const Viewer = whiteboard.remote("viewer", {
  version: 1,
  params: { workspace: WorkspaceId, board: BoardId, tab: TabId },
  hostAddress: () => Server(),
  admission: obj({}),
  methods: { move: method(Move) },
});
