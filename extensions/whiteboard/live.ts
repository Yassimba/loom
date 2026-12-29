// Who has a board open and what moves on it, on the server. Nothing here is stored.
import {
  type Admission,
  type Admit,
  allow,
  arr,
  constant,
  deny,
  event,
  type FacetHost,
  method,
  nullable,
  obj,
  type PiRoamPrincipal,
  str,
  uuidv7,
  WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { callerKey, callerOfPrincipal, Gives } from "@earendil-works/pi-roam/v1/server";
import { BoardId, BoardKind, Here, Live, Looking, type Move, Region, type TabId, Viewer } from "./contract.ts";
import { whiteboard } from "./plugin.ts";

/** One board in one workspace: a board shown in two of them shows each one's people only to that one. */
export const BoardLive = whiteboard.local("live", {
  version: 1,
  params: { workspace: WorkspaceId, board: BoardId },
  members: {
    here: arr(Here),
    live: event(Live),
    send: method(Live),
    looking: method(obj({}), arr(Looking)),
    picture: method(obj({ region: Region }), nullable(str())),
    pictured: method(obj({ request: str(), data: nullable(str()) })),
  },
});

/** How long a page gets to draw a picture. */
const PICTURE_MS = 8_000;
/** A page sends about 30 a second; more than this is dropped, so that nobody floods the others. */
const MOVES_PER_SECOND = 60;

export function serveLive(host: FacetHost<PiRoamPrincipal>): void {
  host.serve(BoardLive, ({ workspace, board }, self) => {
    const live = self.events<Live>();
    const views = host.references(Viewer);
    const waiting = new Map<string, (data: string | null) => void>();
    /** The last move of each view, the latest at the end. */
    const moved = new Map<TabId, Move>();
    let last: Here[] = [];
    const here = self.derive([views], ([held]) => {
      const next = held.flatMap(({ params, principal }): Here[] =>
        params.workspace === workspace && params.board === board && principal?.kind === "person"
          ? [{ tab: params.tab, by: callerOfPrincipal(principal), name: principal.name }]
          : [],
      );
      // The same list as before when only another board's views changed: its holders then hear nothing.
      if (next.length !== last.length || next.some((one, at) => one.tab !== last[at]!.tab || one.name !== last[at]!.name)) last = next;
      return last;
    });
    return {
      here,
      live,
      send: async (value) => {
        // A page also sends when it only drew what someone else did: that is no move of its own.
        if (value.kind === "move" && JSON.stringify(moved.get(value.tab)) !== JSON.stringify(value.move)) {
          moved.delete(value.tab);
          moved.set(value.tab, value.move);
        }
        live.emit(value);
        return null;
      },
      looking: async () => {
        const names = new Map(here.value.map(({ tab, name }) => [tab, name]));
        for (const tab of moved.keys()) if (!names.has(tab)) moved.delete(tab);
        return [...moved].reverse().map(([tab, { view, selected }]): Looking => ({ name: names.get(tab)!, view, selected }));
      },
      picture: async ({ region }) => {
        // The view opened last is the likeliest to be on screen: a browser draws nothing in a hidden tab.
        const view = here.value.at(-1);
        if (!view) return null;
        const request = uuidv7();
        const { promise, resolve } = Promise.withResolvers<string | null>();
        const timer = setTimeout(() => resolve(null), PICTURE_MS);
        waiting.set(request, resolve);
        live.emit({ kind: "picture", tab: view.tab, request, region });
        try {
          return await promise;
        } finally {
          clearTimeout(timer);
          waiting.delete(request);
        }
      },
      pictured: async ({ request, data }) => {
        waiting.get(request)?.(data);
        return null;
      },
    };
  });

  host.serve(
    Viewer,
    ({ workspace, board, tab }, _principal, _admitted, self) => {
      const relay = self.get(BoardLive, { workspace, board });
      let second = 0;
      let moves = 0;
      return {
        move: async (move, ctx) => {
          const now = Math.floor(Date.now() / 1000);
          if (now !== second) [second, moves] = [now, 0];
          return moves++ < MOVES_PER_SECOND ? relay.send({ kind: "move", tab, move }, ctx) : null;
        },
      };
    },
    { admit: looker },
  );
}

const OPEN: Admission<Record<string, never>> = allow({});
const CLOSED: Admission<never> = deny("whiteboard: no access to this board");

/** Lets in whoever may look at the board, for as long as they may. */
const looker: Admit<typeof Viewer, PiRoamPrincipal> = ({ workspace, board }, principal, self) => {
  if (principal.kind === "server") return constant(CLOSED);
  const { answers } = self.get(Gives, { workspace, callerKey: callerKey(principal) });
  return self.derive([answers], ([given]) => {
    const answer = Object.hasOwn(given, board) ? given[board] : undefined;
    return answer?.kind === BoardKind.name && answer.ticks.includes("read") ? OPEN : CLOSED;
  });
};
