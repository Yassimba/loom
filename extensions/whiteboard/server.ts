import { readFile } from "node:fs/promises";
import { pluginFile } from "@earendil-works/chord/plugins";
import { type Ctx, contribute, defineFacet, epochNow, forbidden, isChordError, type PiRoamPrincipal, type SessionId } from "@earendil-works/pi-roam/v1";
import { Http, serveSelections, setRowFacts, Things, thingServer, WorkspaceKindOf } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { RecentSessions } from "./agent-graph/contract.ts";
import { type BoardId, BoardKind, RecentBoards, type Row, StoppedSessions } from "./contract.ts";
import { BoardLive, serveLive } from "./live.ts";
import { whiteboard } from "./plugin.ts";
import type { Element } from "./src/elements.ts";
import { startPlanned } from "./start.ts";
import { BoardStore, ELEMENTS_MAX, ERASED_MAX, serveStore } from "./store.ts";
import { SCRIPT_PATH } from "./vendor/address.ts";

/** How often a board someone works on moves up in the lists of boards: each move is a write that every sidebar hears. */
const TOUCH_MS = 60_000;

export default defineFacet((host) => {
  serveSelections(host, [RecentBoards, StoppedSessions, RecentSessions]);
  const touched = new Map<BoardId, number>();
  /** One start at a time on each board: two people may press at once. */
  const starting = new Map<BoardId, Promise<unknown>>();
  serveStore(host);
  serveLive(host);
  contribute(host, whiteboard.id("excalidraw"), (self) =>
    self.contribute(Http, {
      // A script element carries no sign-in, and this one is the same for everybody.
      routes: { [`GET ${SCRIPT_PATH}`]: { public: true, handler: excalidraw } },
      scripts: [SCRIPT_PATH],
      // Its fonts are inside it.
      csp: { "font-src": ["data:"] },
    }),
  );
  thingServer(host, BoardKind, {
    implement: ({ thing: board, workspace, caller, self }) => {
      const store = self.get(BoardStore, {});
      const live = self.get(BoardLive, { workspace, board });
      const things = self.get(Things, {});
      const readElements = async (ctx: Ctx<PiRoamPrincipal>) => (await store.elements.ofBoard.page({ board }, ELEMENTS_MAX + ERASED_MAX, ctx)).items as Row[];
      return {
        elements: () => self.list("elements", [[store.elements.ofBoard, { board }]]).value,
        here: () => live.here,
        live: () => live.live,
        readElements: (_args, ctx) => readElements(ctx),
        file: ({ id, part }, ctx) => store.file({ board, id, part }, ctx),
        looking: (_args, ctx) => live.looking({}, ctx),
        picture: (args, ctx) => live.picture(args, ctx),
        put: async ({ elements }, ctx) => {
          const won = await store.put({ board, elements }, ctx);
          if (won.length > 0 && Date.now() - (touched.get(board) ?? 0) > TOUCH_MS) {
            touched.set(board, Date.now());
            await setRowFacts(things, BoardKind, { row: board, touchedAt: epochNow() }, ctx);
          }
          if (caller.kind === "agent") {
            const { x, y } = JSON.parse(elements.at(-1)!) as { x?: unknown; y?: unknown };
            if (Number.isFinite(x) && Number.isFinite(y)) await live.send({ kind: "agent", x: x as number, y: y as number }, ctx);
          }
          return won;
        },
        putFile: (file, ctx) => store.putFile({ board, file }, ctx),
        notSessions: async ({ ids }, ctx) => {
          const known = await Promise.all(ids.map((id) => isSession(id, ctx)));
          return ids.filter((_, at) => !known[at]);
        },
        start: async ({ items }, ctx) => {
          // An agent proposes; only a person starts.
          if (caller.kind !== "person") throw forbidden("whiteboard: only a person starts sessions from a board");
          const before = starting.get(board);
          const mine = (async () => {
            await before?.catch(() => undefined);
            const read = async (ctx: Ctx<PiRoamPrincipal>) => (await readElements(ctx)).map(({ data }) => JSON.parse(data) as Element);
            const write = (elements: readonly Element[], ctx: Ctx<PiRoamPrincipal>) =>
              store.put({ board, elements: elements.map((one) => JSON.stringify(one)) }, ctx);
            await startPlanned(items, { read, write }, workspace, ctx);
          })();
          starting.set(board, mine);
          try {
            await mine;
          } finally {
            if (starting.get(board) === mine) starting.delete(board);
          }
          return null;
        },
        pictured: (args, ctx) => live.pictured(args, ctx),
      };
    },
    deleted: async (board, ctx) => {
      touched.delete(board);
      await (await ctx.get(BoardStore, {})).drop({ board }, ctx);
    },
  });
});

async function isSession(workspace: SessionId, ctx: Ctx<PiRoamPrincipal>): Promise<boolean> {
  try {
    return (await ctx.get(WorkspaceKindOf, { workspace })).kind.value === SessionWorkspace.name;
  } catch (error) {
    if (isChordError(error, "forbidden")) return false;
    throw error;
  }
}

async function excalidraw() {
  const script = await readFile(pluginFile("vendor/excalidraw.js.gz"));
  return {
    kind: "bytes" as const,
    mime: "text/javascript",
    size: script.length,
    read: async (offset: number, length: number) => script.subarray(offset, offset + length),
    // Its address changes with its content.
    headers: { "Content-Encoding": "gzip", "Cache-Control": "public, max-age=31536000, immutable" },
  };
}
