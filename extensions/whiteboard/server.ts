import { readFile } from "node:fs/promises";
import { pluginFile } from "@earendil-works/chord/plugins";
import { contribute, defineFacet, epochNow } from "@earendil-works/pi-roam/v1";
import { Http, serveSelections, setRowFacts, Things, thingServer } from "@earendil-works/pi-roam/v1/server";
import { type BoardId, BoardKind, RecentBoards, type Row, StoppedSessions } from "./contract.ts";
import { BoardLive, serveLive } from "./live.ts";
import { whiteboard } from "./plugin.ts";
import { BoardStore, ELEMENTS_MAX, ERASED_MAX, serveStore } from "./store.ts";
import { SCRIPT_PATH } from "./vendor/address.ts";

/** How often a board someone works on moves up in the lists of boards: each move is a write that every sidebar hears. */
const TOUCH_MS = 60_000;

export default defineFacet((host) => {
  serveSelections(host, [RecentBoards, StoppedSessions]);
  const touched = new Map<BoardId, number>();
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
      return {
        elements: () => self.list("elements", [[store.elements.ofBoard, { board }]]).value,
        here: () => live.here,
        live: () => live.live,
        readElements: async (_args, ctx) => (await store.elements.ofBoard.page({ board }, ELEMENTS_MAX + ERASED_MAX, ctx)).items as Row[],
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
        pictured: (args, ctx) => live.pictured(args, ctx),
      };
    },
    deleted: async (board, ctx) => {
      touched.delete(board);
      await (await ctx.get(BoardStore, {})).drop({ board }, ctx);
    },
  });
});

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
