import {
  agentKind,
  agentTool,
  arr,
  bool,
  type Ctx,
  defineFacet,
  described,
  idOf,
  int,
  type JsonObject,
  lit,
  nullable,
  num,
  obj,
  oneOf,
  opt,
  type PiRoamPrincipal,
  type Reference,
  SessionId,
  type Static,
  str,
  ThingsList,
  union,
  until,
  Workspace,
  WorkspaceId,
  withTicks,
} from "@earendil-works/pi-roam/v1";
import { chord, type ToolExecutionApi, type ToolOutcome } from "@earendil-works/pi-roam/v1/worker";
import {
  answered,
  defineTool,
  getThingWith,
  MAKER_NOTE,
  makeAsAgents,
  type SessionObjects,
  thingTools,
  WORKSPACE_FROM,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { thingMention } from "@earendil-works/pi-roam/v1/worker/mentions";
import { BoardId, BoardKind, PART_MAX, PER_CALL, TASK_MAX } from "./contract.ts";
import { type Box, type Change, COLOR_NAMES, changed, drawn, type Element, erased, extent, type Item, placed, shown } from "./src/elements.ts";

const SPACE = agentKind(BoardKind.name);
const MESSAGES = "pi.agent-to-agent.messages";
const A2A = { list: agentTool(MESSAGES, "list"), answer: agentTool(MESSAGES, "answer"), send: agentTool(MESSAGES, "send") };

export default defineFacet((_host, self) => {
  thingTools(self, BoardKind, {
    description:
      "The whiteboard you share with the people in your session: look at what is on it and what they look at, and draw, change and erase beside them. Also shows which session works on what, and proposes new ones for its items. For a diagram, sticky notes, a sketch, a plan.",
    instructions: INSTRUCTIONS,
    tools: ({ here }) => [look(here), draw(here), change(here), erase(here), make(here)],
  });
  thingMention(self, BoardKind, {
    expand: async (board, budget, ctx) => {
      const reader = withTicks(board, "read");
      if (reader === undefined) return { kind: "unavailable" };
      const items = await withSessions(shown(elementsOf(await reader.readElements({}, ctx))), ctx);
      const kept = fitting(items, budget.bytes);
      const content = [{ type: "text" as const, text: JSON.stringify({ items: kept }) }];
      if (kept.length === items.length) return { kind: "expanded", content };
      return { kind: "expanded", content, cut: `${items.length - kept.length} more items; ${agentTool(BoardKind.name, "look")} gives them` };
    },
  });
});

const tool = (name: string) => `await tools.${agentTool(BoardKind.name, name)}`;
const INSTRUCTIONS = `Think and sketch together with the people in your session, on one endless board. They see you draw; you see what they draw, look at and select.

const { people, items } = ${tool("look")}({});
const { picture } = ${tool("draw")}({ picture: true, items: [
  { kind: "note", id: "idea", x: 0, y: 0, text: "Idea" },
  { kind: "rectangle", id: "build", x: 320, y: 40, w: 200, h: 120, text: "Build it", color: "blue" },
  { kind: "arrow", from: "idea", to: "build" },
] });
if (picture) image(picture);
${tool("change")}({ items: [{ id: "build", color: "green" }] });
${tool("change")}({ items: [{ id: "idea", sessions: { add: [session] } }] });
${tool("change")}({ items: [{ id: "build", task: "Build the page in src/page.tsx. Done when its tests pass." }] });
${tool("erase")}({ ids: ["idea"] });

Item: a note, shape, line, arrow, text or frame, with an id. x and y are its top left corner; y goes down. Later items lie over earlier ones. A note is 200 by 200 and its text shrinks to fit; a shape is filled when it has a color, and a line when it is \`closed\` too. An arrow between ids follows them, and a frame takes along what is in it.
Session: who works on a note, shape or frame, any number of them. People see each one's name and status there, live, and open it. look gives them on their item, with a \`status\`: working, failed, or quiet, which is done or waiting: its last answer says which (${A2A.answer}). One without a name or status is hidden from you: ask the person about it. An id comes from a mention, or from ${A2A.list}; your own is in your prompt. change only marks who works where: the session keeps running and hears nothing, so give it its work with ${A2A.send}.
Task: what a new session would do on an item. When people ask you to have items worked on, give each its \`task\` with change; they read it on the board and press Start, which makes the sessions as them. So say that it is ready to start, and end your turn. Do it for the items without a session, and ask about the others: does that session do the work, or a new one? The new agent knows its task and the names of the other items started with it, nothing else: write the goal, the files or links, and when it is done. They all work in the folder of your project, so give each its own files. Once started, the session is on the item and the task is gone; it sends you one message when it is done or stuck.
People: who has the board open, who moved last first; find who asks you by name. Their "this" is what they selected, else what is on their screen: look({ area: person.screen }).
Area: a part of the board, { x, y, w, h }. look takes one, and draw answers where your drawing is.
Picture: ask for one to check what you drew, or to see what a \`drawing\` (by pen) or an \`image\` shows. Give it to image(); never return it, it is a long text. It can take seconds, and opens the board beside the chat of the people here; with nobody here there is none. Everything else is quick.

You need not find free space: a drawing that would cover what is there moves beside it as a whole. Leave 40 between notes and 100 along an arrow. Leave people's items as they are unless they ask.`;

const BOARD = opt(described(BoardId, "Your session's own when left out."));

const at = num({ min: -1e6, max: 1e6 });
const size = num({ min: 10, max: 20_000 });
const id = opt(str({ min: 1, max: 64, pattern: "^[A-Za-z0-9_-]+$" }));
const words = str({ max: 5_000 });
const color = opt(oneOf(...COLOR_NAMES));
const Spot = obj({ x: at, y: at });
const End = described(union([str(), Spot]), "The id of an item, also one of this call, or a point.");
const SESSIONS_MAX = 20;
const Sessions = arr(SessionId, { max: SESSIONS_MAX });
const sessions = opt(described(Sessions, "Ids of the sessions that work on it."));
const DrawItem = union([
  obj({ kind: lit("note"), id, x: at, y: at, text: words, color, w: opt(size), h: opt(size), sessions }),
  obj({ kind: oneOf("rectangle", "ellipse", "diamond"), id, x: at, y: at, w: size, h: size, text: opt(words), color, sessions }),
  obj({ kind: lit("triangle"), id, x: at, y: at, w: size, h: size, color }),
  obj({ kind: lit("line"), id, points: arr(Spot, { min: 2, max: 200 }), closed: opt(bool()), dashed: opt(bool()), color }),
  obj({ kind: lit("arrow"), id, from: End, to: End, text: opt(words), heads: opt(oneOf("none", "end", "both")), dashed: opt(bool()), color }),
  obj({
    kind: lit("text"),
    id,
    x: at,
    y: at,
    text: words,
    size: opt(described(num({ min: 8, max: 200 }), "Of the letters, in pixels: 20.")),
    w: opt(size),
    color,
  }),
  obj({ kind: lit("frame"), id, x: at, y: at, w: size, h: size, text: words, sessions }),
]);
const SessionsChange = opt(described(obj({ add: opt(Sessions), remove: opt(Sessions) }), "Ids of sessions to put on it or take off; the others stay."));
const Task = opt(described(str({ max: TASK_MAX }), "What a new session would do here, for a person to start. Empty takes it away."));
const ChangeItem = obj({ id: str(), x: opt(at), y: opt(at), w: opt(size), h: opt(size), text: opt(words), color, sessions: SessionsChange, task: Task });
const Working = obj({ id: str(), name: opt(str()), status: opt(oneOf("working", "failed", "quiet")) });
type Working = Static<typeof Working>;
const ShownItem = obj({
  id: str(),
  kind: str(),
  x: int(),
  y: int(),
  w: int(),
  h: int(),
  text: opt(str()),
  color: opt(str()),
  from: opt(str()),
  to: opt(str()),
  frame: opt(str()),
  sessions: opt(arr(Working)),
  task: opt(str()),
});
const Area = obj({ x: num(), y: num(), w: num(), h: num() });
const AreaArg = opt(
  described(
    obj({ x: at, y: at, w: num({ min: 1, max: 2e6 }), h: num({ min: 1, max: 2e6 }) }),
    "Only the items that touch this part; all of them when left out.",
  ),
);
const PictureArg = opt(described(bool(), "Also answer a `picture`, for image()."));
const Picture = { picture: opt(obj({ type: lit("image"), data: str(), mimeType: str() })) };
const Person = obj({ name: str(), screen: described(Area, "What they see now."), selected: described(arr(str()), "Ids.") });
const Changed = obj({ board: BoardId, ids: arr(str()) });
const CHANGED = "Answers the ids it did; one that is missing was gone, or a person changed it at that moment: look again.";

type Board = Reference<typeof BoardKind.contract>;
type Here = SessionObjects["here"];

/** The board a call was about, as its answer names it. */
function onBoard(_args: object, outcome: ToolOutcome | undefined): JsonObject {
  const answer = outcome?.structuredOutput;
  const board = answer !== null && typeof answer === "object" && !Array.isArray(answer) ? answer.board : undefined;
  return typeof board === "string" ? { board } : {};
}

/** The session's own board: the one people have open, else its first, the one its Whiteboard button opens. */
async function ownBoard(here: Here, ctx: Ctx<PiRoamPrincipal>): Promise<BoardId | undefined> {
  const { list } = await ctx.get(ThingsList, { workspace: here.info.value.workspace, kind: BoardKind.name, from: "here" });
  const { rows } = await until(list, () => true, ctx);
  const boards = rows.flatMap((row) => (row.hidden ? [] : (idOf(BoardKind, row) ?? [])));
  if (boards.length < 2) return boards[0];
  for (const board of boards) {
    const ref = await getThingWith(BoardKind, board, "read", ctx);
    if ((await until(ref.here!, () => true, ctx)).length > 0) return board;
  }
  return boards[0];
}

async function given(here: Here, board: BoardId | undefined, ctx: Ctx<PiRoamPrincipal>): Promise<BoardId> {
  const own = board ?? (await ownBoard(here, ctx));
  if (own === undefined) throw new Error("no_board: your session has no whiteboard yet. draw makes it.");
  return own;
}

/** How long a page gets to show a board it was asked to open. */
const OPEN_MS = 5_000;

/** Opens `board` beside the chat of whoever is in the session, unless someone has it open; waits until it is there. */
async function shownToPeople(board: BoardId, api: Pick<ToolExecutionApi, "executeTool">, context: Parameters<typeof chord>[1]): Promise<void> {
  const watched = (ctx: Ctx<PiRoamPrincipal>, now: (count: number) => boolean) =>
    getThingWith(BoardKind, board, "read", ctx).then((ref) => until(ref.here!, (here) => now(here.length), ctx));
  if ((await chord((ctx) => watched(ctx, () => true), context)).length > 0) return;
  // Refused when someone switched that tool off: the board then stays closed.
  const opened = await api.executeTool(agentTool(Workspace.name, "open"), { thing: board }, context);
  if (opened.isError) return;
  await chord(async (ctx) => {
    const { promise: late, resolve } = Promise.withResolvers<void>();
    const timer = setTimeout(resolve, OPEN_MS);
    await Promise.race([watched(ctx, (count) => count > 0).catch(() => undefined), late]);
    clearTimeout(timer);
  }, context);
}

type Image = { readonly type: "image"; readonly data: string; readonly mimeType: string };

/** A picture of `region`; none when no page has the board open. */
async function pictureOf(ref: Pick<Required<Board>, "picture">, region: Box, ctx: Ctx<PiRoamPrincipal>): Promise<Image | undefined> {
  const data = await ref.picture({ region }, ctx);
  return data === null ? undefined : { type: "image", data, mimeType: "image/jpeg" };
}

/** `answer` with a picture: the model gets that as one, not as text. */
function withPicture<T extends object>({ answer, image }: { readonly answer: T; readonly image: Image | undefined }) {
  return {
    output: [...(image ? [image] : []), { type: "text" as const, text: JSON.stringify(answer) }],
    structuredOutput: image ? { ...answer, picture: image } : answer,
  };
}

function look(here: Here) {
  return defineTool({
    name: "look",
    subject: onBoard,
    description: "What is on the whiteboard, who has it open, what each of them sees and what they selected.",
    parameters: obj({ area: AreaArg, picture: PictureArg, board: BOARD }),
    structuredOutputSchema: obj({
      board: described(nullable(BoardId), "None yet: draw makes it."),
      area: described(Area, "The part you asked for, else where all the items are."),
      people: arr(Person),
      items: arr(ShownItem),
      ...Picture,
    }),
    replay: "safe",
    execute: async ({ board, area, picture }, api, context) => {
      const own = board ?? (await chord((ctx) => ownBoard(here, ctx), context));
      if (own === undefined) return withPicture({ answer: { board: null, area: areaOf(extent([])), people: [], items: [] }, image: undefined });
      if (picture) await shownToPeople(own, api, context);
      const { answer, image } = await chord(async (ctx) => {
        const { ref, elements } = await opened(own, "read", ctx);
        const part = boxed(area) ?? extent(elements);
        const image = picture ? await pictureOf(ref, part, ctx) : undefined;
        const items = await withSessions(shown(elements, boxed(area)), ctx);
        return { answer: { board: own, area: areaOf(part), people: await peopleOn(ref, ctx), items }, image };
      }, context);
      return withPicture({ answer: { ...answer, items: await asked(answer.items, api, context) }, image });
    },
  });
}

/** How many steps people see a drawing appear in, and how long each waits for the next. */
const STEPS = 12;
const STEP_MS = 90;

function draw(here: Here) {
  return defineTool({
    name: "draw",
    subject: onBoard,
    description:
      "Adds items to the whiteboard, and makes your session's when it has none. Answers their `ids` (yours where you gave one), in order, and the `area` they are in: when they would cover what is there, " +
      "all of them move to free space nearby, and `moved` is true.",
    parameters: obj({
      items: arr(DrawItem, { min: 1, max: 200 }),
      picture: PictureArg,
      overlap: opt(described(bool(), "Never move: to label or mark what is there. Frames, arrows and your own items over each other need no `overlap`.")),
      board: BOARD,
    }),
    structuredOutputSchema: obj({ board: BoardId, ids: arr(str()), area: Area, moved: bool(), ...Picture }),
    execute: async ({ board, items, picture, overlap }, api, context) => {
      const own = await chord(async (ctx) => {
        const known = board ?? (await ownBoard(here, ctx));
        return known ?? makeAsAgents(here, undefined, BoardKind, { name: here.info.value.name || "Whiteboard", input: {} }, ctx);
      }, context);
      if (picture) await shownToPeople(own, api, context);
      return withPicture(
        await chord(async (ctx) => {
          const { ref, elements } = await opened(own, "draw", ctx);
          await areSessions(
            ref,
            items.flatMap((one) => ("sessions" in one ? (one.sessions ?? []) : [])),
            ctx,
          );
          const [person] = await ref.looking({}, ctx);
          const place = overlap ? { items: items as readonly Item[], moved: false } : placed(items as readonly Item[], elements, person?.view);
          const made = drawn(place.items, elements);
          const watched = (await until(ref.here, () => true, ctx)).length > 0;
          const step = watched ? Math.ceil(made.elements.length / STEPS) : PER_CALL;
          for (let from = 0; from < made.elements.length; from += step) {
            if (from > 0) await new Promise((next) => setTimeout(next, STEP_MS));
            await put(ref, made.elements.slice(from, from + step), ctx);
          }
          const ids = new Set(made.ids);
          const area = extent(made.elements.filter(({ id }) => ids.has(id)));
          return {
            answer: { board: own, ids: made.ids, area: areaOf(area), moved: place.moved },
            image: picture ? await pictureOf(ref, area, ctx) : undefined,
          };
        }, context),
      );
    },
  });
}

function change(here: Here) {
  return defineTool({
    name: "change",
    subject: onBoard,
    description: `Moves, resizes, recolors or rewrites items, puts sessions on them or takes them off, and proposes new sessions with \`task\`: give an id and only what changes. What belongs to an item follows it. ${CHANGED}`,
    parameters: obj({ items: arr(ChangeItem, { min: 1, max: 200 }), board: BOARD }),
    structuredOutputSchema: Changed,
    execute: async ({ board, items }, _api, context) =>
      answered(
        await chord(async (ctx) => {
          const own = await given(here, board, ctx);
          const { ref, elements } = await opened(own, "draw", ctx);
          await areSessions(
            ref,
            items.flatMap((one) => one.sessions?.add ?? []),
            ctx,
          );
          const won = new Set(await put(ref, changed(items as readonly Change[], elements), ctx));
          return { board: own, ids: items.map((one) => one.id).filter((one) => won.has(one)) };
        }, context),
      ),
  });
}

function erase(here: Here) {
  return defineTool({
    name: "erase",
    subject: onBoard,
    description: `Erases items, with their text. ${CHANGED}`,
    parameters: obj({ ids: arr(str(), { min: 1, max: PER_CALL }), board: BOARD }),
    structuredOutputSchema: Changed,
    execute: async ({ board, ids }, _api, context) =>
      answered(
        await chord(async (ctx) => {
          const own = await given(here, board, ctx);
          const { ref, elements } = await opened(own, "draw", ctx);
          const next = erased(ids, elements);
          const won = new Set(next.length === 0 ? [] : await put(ref, next, ctx));
          return { board: own, ids: ids.filter((one) => won.has(one)) };
        }, context),
      ),
  });
}

function make(here: Here) {
  return defineTool({
    name: "make",
    description: `Makes one more whiteboard, for when your session's own is not the place: in your session, or in a place (${WORKSPACE_FROM}). ${MAKER_NOTE}`,
    parameters: obj({ name: str({ min: 1, max: 200 }), workspace: opt(WorkspaceId) }),
    structuredOutputSchema: obj({ board: BoardId }),
    subject: onBoard,
    execute: async ({ workspace, name }, _api, context) =>
      answered({ board: await chord((ctx) => makeAsAgents(here, workspace, BoardKind, { name, input: {} }, ctx), context) }),
  });
}

const elementsOf = (rows: readonly { readonly data: string }[]) => rows.map(({ data }) => JSON.parse(data) as Element);

async function opened<T extends "read" | "draw">(board: BoardId, tick: T, ctx: Ctx<PiRoamPrincipal>) {
  const ref = await getThingWith(BoardKind, board, tick, ctx);
  const elements = elementsOf(await ref.readElements!({}, ctx));
  // By Excalidraw's order, the lowest first.
  elements.sort((a, b) => ((a.index ?? "") < (b.index ?? "") ? -1 : 1));
  return { ref, elements };
}

/** Writes `elements` in messages the server takes; answers the ids that won. */
async function put(ref: Pick<Required<Board>, "put">, elements: readonly Element[], ctx: Ctx<PiRoamPrincipal>): Promise<string[]> {
  const won: string[] = [];
  let part: string[] = [];
  let bytes = 0;
  const send = async () => {
    if (part.length > 0) won.push(...(await ref.put({ elements: part }, ctx)));
    part = [];
    bytes = 0;
  };
  for (const element of elements) {
    const data = JSON.stringify(element);
    if (part.length === PER_CALL || bytes + data.length > PART_MAX) await send();
    part.push(data);
    bytes += data.length;
  }
  await send();
  return won;
}

const areaOf = ({ x, y, width, height }: Box) => ({ x: Math.round(x), y: Math.round(y), w: Math.round(width), h: Math.round(height) });

/** Who has the board open, the part each has on screen and what they selected. */
const peopleOn = async (ref: Pick<Required<Board>, "looking">, ctx: Ctx<PiRoamPrincipal>) =>
  (await ref.looking({}, ctx)).map(({ name, view, selected }) => ({ name, screen: areaOf(view), selected }));

/** Refuses the ids an item can't hold: people could not open them, nor see what they do. */
async function areSessions(ref: Pick<Required<Board>, "notSessions">, ids: readonly SessionId[], ctx: Ctx<PiRoamPrincipal>): Promise<void> {
  const wrong = ids.length === 0 ? [] : await ref.notSessions({ ids: [...new Set(ids)] }, ctx);
  if (wrong.length > 0)
    throw new Error(
      `no_session: ${wrong.join(", ")} is no session of this Pi. Take an id from a mention or from ${A2A.list}. Only a person can put a session of someone else's Pi on a board, by dragging it from the sidebar.`,
    );
}

const statusOf = (attention: string) => (attention === "working" || attention === "failed" ? attention : "quiet");

/** `items` with the name and status of each session on them that these agents have a role in. */
async function withSessions(items: ReturnType<typeof shown>, ctx: Ctx<PiRoamPrincipal>) {
  const ids = [...new Set(items.flatMap(({ sessions }) => sessions ?? []))];
  const found = await Promise.all(
    ids.map(async (id): Promise<Working> => {
      try {
        const held = await ctx.get(Workspace, { workspace: id as WorkspaceId });
        const { attention } = await until(held.activity!, () => true, ctx);
        return { id, name: held.info.value.name, status: statusOf(attention) };
      } catch {
        return { id };
      }
    }),
  );
  const byId = new Map(found.map((one) => [one.id, one]));
  return items.map(({ sessions, ...item }) => (sessions ? { ...item, sessions: sessions.map((id) => byId.get(id)!) } : item));
}

type Seen = Awaited<ReturnType<typeof withSessions>>;

/** `items` with what the agent to agent tools tell of the sessions these agents have no role in. */
async function asked(items: Seen, api: Pick<ToolExecutionApi, "executeTool">, context: Parameters<typeof chord>[1]): Promise<Seen> {
  const hidden = new Set(items.flatMap((item) => ("sessions" in item ? item.sessions : [])).flatMap(({ id, name }) => (name === undefined ? [id] : [])));
  const known = new Map<string, Working>();
  let cursor: string | undefined;
  while (hidden.size > known.size) {
    const page = await api.executeTool(A2A.list, cursor === undefined ? {} : { cursor }, context);
    // Refused to a subagent, and where a person switched it off: those sessions then stay without a name.
    if (page.isError) break;
    const { sessions, next } = page.structuredOutput as { sessions: { may: string; session: string; name: string }[]; next?: string };
    for (const { may, session, name } of sessions) if (may === "start" && hidden.has(session)) known.set(session, { id: session, name });
    cursor = next;
    if (cursor === undefined) break;
  }
  await Promise.all(
    [...known].map(async ([session, one]) => {
      const now = await api.executeTool(A2A.answer, { session }, context);
      if (now.isError) return;
      const { state } = now.structuredOutput as { state: "working" | "idle" };
      known.set(session, { ...one, status: state === "working" ? "working" : "quiet" });
    }),
  );
  return items.map((item) => ("sessions" in item ? { ...item, sessions: item.sessions.map((one) => known.get(one.id) ?? one) } : item));
}

const boxed = (area: { x: number; y: number; w: number; h: number } | undefined): Box | undefined =>
  area && { x: area.x, y: area.y, width: area.w, height: area.h };

/** The first of `items` that fit in `bytes` as JSON. */
function fitting<T>(items: readonly T[], bytes: number): T[] {
  let left = bytes - 20;
  const end = items.findIndex((item) => {
    left -= Buffer.byteLength(JSON.stringify(item)) + 1;
    return left < 0;
  });
  return end === -1 ? [...items] : items.slice(0, end);
}
