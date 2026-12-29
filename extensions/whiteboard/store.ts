import {
  and,
  arr,
  eq,
  type FacetHost,
  gt,
  int,
  invalid,
  method,
  nullable,
  obj,
  type PiRoamPrincipal,
  queries,
  query,
  str,
  type Tx,
} from "@earendil-works/pi-roam/v1";
import { BoardId, FilePart, Row } from "./contract.ts";
import { messages } from "./messages.ts";
import { whiteboard } from "./plugin.ts";

export const ELEMENTS_MAX = 10_000;
const BYTES_MAX = 30_000_000;
const FILE_BYTES_MAX = 200_000_000;
/** How many erased elements a board keeps, so that undo can bring them back on every page. */
export const ERASED_MAX = 1_000;

export const BoardStore = whiteboard.local("store", {
  version: 1,
  params: {},
  members: {
    elements: queries(Row, { ofBoard: obj({ board: BoardId }) }),
    put: method(obj({ board: BoardId, elements: arr(str()) }), arr(str())),
    file: method(obj({ board: BoardId, id: str(), part: int() }), nullable(FilePart)),
    putFile: method(obj({ board: BoardId, file: FilePart })),
    drop: method(obj({ board: BoardId })),
  },
});

const Elements = whiteboard.table("elements", {
  version: 1,
  columns: { board: BoardId, id: str(), version: int(), nonce: int(), data: str(), erasedAt: int() },
  key: ["board", "id"],
  indexes: { by_erased: ["board", "erasedAt"] },
});
const Files = whiteboard.table("files", {
  version: 1,
  columns: { board: BoardId, id: str(), part: int(), parts: int(), type: str(), data: str() },
  key: ["board", "id", "part"],
});
const Boards = whiteboard.table("boards", {
  version: 1,
  columns: { board: BoardId, elements: int(), erased: int(), bytes: int(), fileBytes: int() },
  key: ["board"],
});

type Parsed = Row & { readonly erased: boolean };

/** An element as a page sent it, checked for what the store relies on. */
function parsed(data: string): Parsed {
  let element: unknown;
  try {
    element = JSON.parse(data);
  } catch {}
  const { id, version, versionNonce, isDeleted } = (element ?? {}) as Record<string, unknown>;
  if (typeof id !== "string" || id === "" || id.length > 64 || !Number.isSafeInteger(version) || !Number.isSafeInteger(versionNonce))
    throw invalid("args", "whiteboard: an element has an id, a version and a versionNonce");
  return { id, version: version as number, nonce: versionNonce as number, data, erased: isDeleted === true };
}

export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
  host.serve(BoardStore, (_params, self) => {
    const elements = self.table(Elements);
    const files = self.table(Files);
    const boards = self.table(Boards);
    const boardIn = async (tx: Tx, board: BoardId) => (await tx.get(boards, { board })) ?? { board, elements: 0, erased: 0, bytes: 0, fileBytes: 0 };
    return {
      elements: self.queries(
        elements,
        { map: ({ id, version, nonce, data }) => ({ id, version, nonce, data }), reads: ["id", "version", "nonce", "data"] },
        {
          ofBoard: ({ board }: { board: BoardId }) =>
            query(Elements)
              .where((row) => eq(row.board, board))
              .orderBy((row) => row.id, "asc"),
        },
      ),
      put: ({ board, elements: sent }, ctx) => {
        const all = sent.map(parsed);
        return self.tx(async (tx) => {
          const counts = await boardIn(tx, board);
          const won: string[] = [];
          for (const { erased, ...one } of all) {
            const old = await tx.get(elements, { board, id: one.id });
            // Excalidraw's own rule, which every page applies too: so all of them end with the same board.
            if (old && (old.version > one.version || (old.version === one.version && old.nonce <= one.nonce))) continue;
            tx.put(elements, { board, ...one, erasedAt: erased ? old?.erasedAt || Date.now() : 0 });
            counts.elements += old ? 0 : 1;
            counts.bytes += one.data.length - (old?.data.length ?? 0);
            counts.erased += Number(erased) - Number((old?.erasedAt ?? 0) > 0);
            won.push(one.id);
          }
          if (counts.erased > ERASED_MAX) {
            let over = counts.erased - ERASED_MAX;
            const oldest = query(Elements)
              .where((row) => and(eq(row.board, board), gt(row.erasedAt, 0)))
              .orderBy((row) => row.erasedAt, "asc");
            for await (const { id, data } of tx.rows(elements, oldest)) {
              if (over-- <= 0) break;
              tx.delete(elements, { board, id });
              counts.elements--;
              counts.erased--;
              counts.bytes -= data.length;
            }
          }
          if (counts.elements - counts.erased > ELEMENTS_MAX || counts.bytes > BYTES_MAX) throw full();
          if (won.length > 0) tx.put(boards, counts);
          return won;
        }, ctx);
      },
      file: ({ board, id, part }, ctx) =>
        self.tx(async (tx) => {
          const row = await tx.get(files, { board, id, part });
          return row ? ({ id, part, parts: row.parts, type: row.type, data: row.data } as FilePart) : null;
        }, ctx),
      putFile: ({ board, file }, ctx) =>
        self.tx(async (tx) => {
          const { id, part } = file;
          // An image never changes under its id: the first one stays.
          if (await tx.get(files, { board, id, part })) return null;
          const counts = await boardIn(tx, board);
          counts.fileBytes += file.data.length;
          if (counts.fileBytes > FILE_BYTES_MAX) throw full();
          tx.put(files, { board, ...file });
          tx.put(boards, counts);
          return null;
        }, ctx),
      drop: ({ board }, ctx) =>
        self.tx(async (tx) => {
          tx.deleteWhere(elements, (row) => eq(row.board, board));
          tx.deleteWhere(files, (row) => eq(row.board, board));
          tx.delete(boards, { board });
          return null;
        }, ctx),
    };
  });
}

const full = () => invalid("args", "whiteboard: the board is full", { message: messages.message("full") });
