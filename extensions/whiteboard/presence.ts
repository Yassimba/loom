// The others on the board: their cursors, selections and laser, and following one of them.
import { callerKeyOf, uuidv7, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type Access, useAction, useEvents, useHeld } from "@earendil-works/pi-roam/v1/web";
import type { Collaborator, ExcalidrawImperativeAPI, SocketId } from "@excalidraw/excalidraw/types";
import { useCallback, useEffect, useEffectEvent, useMemo, useRef } from "react";
import { type BoardId, type BoardKind, type Here, type Move, PER_CALL, type TabId, Viewer } from "./contract.ts";
import type { Engine } from "./excalidraw.d.ts";

const MOVE_MS = 33;
/** How long the agent's cursor stays after its last change. */
const AGENT_MS = 4_000;
const AGENT = "agent" as SocketId;
const NOTHING = [] as const;

export function usePresence(props: {
  readonly engine: Engine;
  readonly api: ExcalidrawImperativeAPI | undefined;
  readonly workspace: WorkspaceId;
  readonly board: BoardId;
  readonly here: readonly Here[];
  readonly read: Access<typeof BoardKind.contract, "read"> | undefined;
  readonly agentName: string;
}) {
  const { engine, api, workspace, board, here, read, agentName } = props;
  const tab = useMemo(() => uuidv7() as TabId, []);
  const params = useMemo(() => ({ workspace, board, tab }), [workspace, board, tab]);
  const viewer = useHeld(Viewer, params, NOTHING);
  const held = viewer.kind === "ready" ? viewer.held.plain : undefined;
  const action = useAction(held);
  const moves = useRef(new Map<TabId, Move>());
  const agent = useRef<{ readonly x: number; readonly y: number } | undefined>(undefined);
  const agentTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pointer = useRef<Pick<Move, "pointer" | "laser" | "down">>({ pointer: null, laser: false, down: false });
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const show = useEffectEvent(() => {
    if (!api) return;
    const others = new Map<SocketId, Collaborator>();
    for (const one of here) {
      if (one.tab === tab) continue;
      const move = moves.current.get(one.tab);
      const socketId = one.tab as unknown as SocketId;
      others.set(socketId, {
        id: callerKeyOf(one.by),
        socketId,
        username: one.name,
        ...(move
          ? {
              ...(move.pointer ? { pointer: { ...move.pointer, tool: move.laser ? ("laser" as const) : ("pointer" as const) } } : {}),
              button: move.down ? ("down" as const) : ("up" as const),
              selectedElementIds: Object.fromEntries(move.selected.map((id) => [id, true as const])),
            }
          : {}),
      });
    }
    if (agent.current) others.set(AGENT, { id: AGENT, socketId: AGENT, username: agentName, pointer: { ...agent.current, tool: "pointer" }, button: "up" });
    api.updateScene({ collaborators: others });
  });

  const follow = useEffectEvent((whom: string | undefined) => {
    const view = whom === undefined ? undefined : moves.current.get(whom as TabId)?.view;
    if (!api || !view || view.width === 0) return;
    const bounds = [view.x, view.y, view.x + view.width, view.y + view.height] as const;
    const { appState } = engine.zoomToFitBounds({ appState: api.getAppState(), bounds, fitToViewport: true, viewportZoomFactor: 1 });
    api.updateScene({ appState });
  });

  const send = useEffectEvent(() => {
    timer.current = undefined;
    if (!api || !held) return;
    const { scrollX, scrollY, zoom, width, height, selectedElementIds } = api.getAppState();
    const view = { x: -scrollX, y: -scrollY, width: width / zoom.value, height: height / zoom.value };
    const move = { ...pointer.current, selected: Object.keys(selectedElementIds).slice(0, PER_CALL), view };
    // One lost is no loss: the next one says where things are.
    void action.overlap((ctx) => held.move(move, ctx));
  });
  const schedule = useCallback(() => {
    timer.current ??= setTimeout(send, MOVE_MS);
  }, []);

  // Someone came: they learn where this view is from its next move.
  useEffect(() => {
    show();
    schedule();
  }, [api, held, here]);
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      clearTimeout(agentTimer.current);
    },
    [],
  );
  useEvents(read?.live, ({ value }) => {
    if (value.kind === "move" && value.tab !== tab) {
      moves.current.set(value.tab, value.move);
      show();
      if ((api?.getAppState().userToFollow?.socketId as string | undefined) === value.tab) follow(value.tab);
    } else if (value.kind === "agent") {
      agent.current = value;
      clearTimeout(agentTimer.current);
      agentTimer.current = setTimeout(() => {
        agent.current = undefined;
        show();
      }, AGENT_MS);
      show();
    }
  });

  return {
    tab,
    follow,
    /** This page's cursor moved, in the board's coordinates. */
    moved: useCallback(
      (at: { readonly x: number; readonly y: number; readonly tool: "pointer" | "laser" }, button: "down" | "up") => {
        pointer.current = { pointer: { x: at.x, y: at.y }, laser: at.tool === "laser", down: button === "down" };
        schedule();
      },
      [schedule],
    ),
    /** This page scrolled or zoomed. A follower says nothing: two who follow each other would never come to rest. */
    scrolled: useCallback(() => {
      if (!api?.getAppState().userToFollow) schedule();
    }, [api, schedule]),
  };
}
