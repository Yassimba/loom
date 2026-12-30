import { checkValue, obj, SessionId, str } from "@earendil-works/pi-roam/v1";
import type { MentionPart } from "@earendil-works/pi-roam/v1/mentions";
import { SessionMention, SessionSubject } from "@earendil-works/pi-roam/v1/sessions";
import {
  CheckIcon,
  slotOf,
  type ThingViewProps,
  useAction,
  useCommandTakes,
  useErrorText,
  useEvents,
  useHost,
  useMessages,
  usePageSlot,
} from "@earendil-works/pi-roam/v1/web";
import { carriesMentions, droppedMentions } from "@earendil-works/pi-roam/v1/web/mentions";
import type { OrderedExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { AppState, ExcalidrawImperativeAPI, OnUserFollowedPayload } from "@excalidraw/excalidraw/types";
import { type KeyboardEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import styles from "./board.module.css";
import type { BoardKind, Row } from "./contract.ts";
import type { Engine } from "./excalidraw.d.ts";
import { FullScreen } from "./full-screen.tsx";
import { LastBoard } from "./last-board.ts";
import { LastView } from "./last-view.ts";
import { useEngine } from "./load.ts";
import { BOARDS, Workers } from "./look.ts";
import { messages } from "./messages.ts";
import { useOwners } from "./owners.tsx";
import { picture } from "./picture.ts";
import { usePresence } from "./presence.ts";
import { SessionsLayer, Worker } from "./sessions-layer.tsx";
import { type Box, boxOf, type Color, changed, drawn, type Element, hostAt, type Item, NOTE_SIZE, type Point, type Worked, worked } from "./src/elements.ts";
import { StartPanel } from "./start-panel.tsx";
import { elementsOf, useSync } from "./sync.ts";
import { type Tool, Toolbar } from "./toolbar.tsx";
import { useDark } from "./use-dark.ts";
import { WaitingList } from "./waiting-list.tsx";

export const BOARD_READ = ["elements", "here"] as const;
type Props = ThingViewProps<typeof BoardKind, typeof BOARD_READ>;

export function BoardScreen(props: Props) {
  const { t } = useMessages(messages);
  const engine = useEngine();
  if (engine === undefined || engine === "failed") return <p className={styles.waiting}>{t(engine ?? "loading")}</p>;
  return <Board {...props} engine={engine} />;
}

const NOTE = "note";
/**
 * What a session of another Pi is dragged as by the shared-pis plugin, which also sends what is asked of it to that Pi:
 * its id alone is enough here. Not imported, since a plugin loaded on its own can't reach another's folder.
 */
const SHARED_SESSION = "yassimba.shared-pis.session";
const SharedSubject = obj({ pi: str(), session: SessionId });
const SESSIONS = [SessionMention.name, SHARED_SESSION];
/** The session a dragged mention names. */
function sessionIn({ type, subject }: MentionPart): string | undefined {
  const schema = type === SessionMention.name ? SessionSubject : type === SHARED_SESSION ? SharedSubject : undefined;
  return schema && checkValue(schema, subject) === undefined ? (subject as { session: string }).session : undefined;
}
/** What a session dropped on an empty spot gets. */
const CARD = { w: 280, h: 60 };
const UI = {
  canvasActions: { changeViewBackgroundColor: false, clearCanvas: false, loadScene: false, saveToActiveFile: false, toggleTheme: false },
} as const;

function Board({ engine, workspace, thing, held }: Props & { readonly engine: Engine }) {
  const { t } = useMessages(messages);
  const errorText = useErrorText();
  const frame = useRef<HTMLDivElement>(null);
  const [api, setApi] = useState<ExcalidrawImperativeAPI>();
  const [tool, setTool] = useState<Tool>("selection");
  const [color, setColor] = useState<Color>("yellow");
  const { read, draw } = held.can;
  const rows = held.data.elements.rows;
  const [, setLast] = usePageSlot(LastBoard, workspace);
  useEffect(() => setLast(thing), [setLast, thing]);
  const [workers, setWorkers] = usePageSlot(Workers, BOARDS);
  const dark = useDark();
  const piTakes = useCommandTakes();

  const sync = useSync({ engine, api, rows, read, draw });
  const presence = usePresence({ engine, api, workspace, board: thing, here: held.data.here, read, agentName: t("agent") });
  const pictures = useAction(draw);
  const latest = useRef<Latest>({ api, rows });
  useEffect(() => {
    latest.current = { api, rows };
  }, [api, rows]);
  useEvents(read?.live, ({ value }) => {
    if (value.kind !== "picture" || value.tab !== presence.tab || !draw) return;
    const { request, region } = value;
    void pictures.overlap(async (ctx) => {
      const ready = await caughtUp(() => latest.current);
      return draw.pictured({ request, data: ready ? await picture(engine, ready, region).catch(() => null) : null }, ctx);
    });
  });

  // Not usePageSlot: that would draw the board again at every step of a scroll.
  const lastView = slotOf(useHost(), LastView, thing);
  const start = useMemo(() => {
    const view = lastView.read();
    return {
      elements: elementsOf(engine, rows),
      scrollToContent: view === null,
      appState: {
        ...(view && { scrollX: view.scrollX, scrollY: view.scrollY, zoom: { value: view.zoom as AppState["zoom"]["value"] } }),
        // The dots behind the board show through.
        viewBackgroundColor: "transparent",
        currentItemRoughness: 0,
        currentItemFontFamily: 6,
        currentItemArrowType: "elbow",
        currentItemFillStyle: "solid",
        objectsSnapModeEnabled: true,
      } satisfies Partial<AppState>,
    };
    // Only what Excalidraw starts with: useSync brings in the rest.
  }, [engine]);

  const [items, setItems] = useState<readonly Worked[]>([]);
  const { owners, follow: followOwners } = useOwners(items);
  const [target, setTarget] = useState<Box>();

  const openedAt = useRef<Pick<AppState, "scrollX" | "scrollY" | "zoom">>(undefined);
  /** What moves with the board: the dots behind it, and the sessions over it. */
  const follow = ({ scrollX, scrollY, zoom }: Pick<AppState, "scrollX" | "scrollY" | "zoom">) => {
    const board = frame.current;
    if (!board) return;
    board.style.setProperty("--board-x", `${scrollX * zoom.value}px`);
    board.style.setProperty("--board-y", `${scrollY * zoom.value}px`);
    board.style.setProperty("--board-dot", `${dotStep(zoom.value)}px`);
    board.style.setProperty("--board-zoom", `${zoom.value}`);
    openedAt.current ??= { scrollX, scrollY, zoom };
    const from = openedAt.current;
    const moved = scrollX !== from.scrollX || scrollY !== from.scrollY || zoom.value !== from.zoom.value;
    // A board nobody moved opens at what is on it, also when that was drawn since.
    if (moved || lastView.read()) lastView.set({ scrollX, scrollY, zoom: zoom.value });
  };

  const pointOf = ({ clientX, clientY }: { readonly clientX: number; readonly clientY: number }): Point => {
    const { scrollX, scrollY, zoom, offsetLeft, offsetTop } = api!.getAppState();
    return { x: (clientX - offsetLeft) / zoom.value - scrollX, y: (clientY - offsetTop) / zoom.value - scrollY };
  };
  const scene = () => api!.getSceneElementsIncludingDeleted() as unknown as readonly Element[];
  /** Writes `next` over the elements they are, and adds the ones that are new, as one step to undo. */
  const put = (next: readonly Element[]) => {
    const byId = new Map(next.map((one) => [one.id, one]));
    const old = scene();
    const ids = new Set(old.map(({ id }) => id));
    const elements = [...old.map((one) => byId.get(one.id) ?? one), ...next.filter(({ id }) => !ids.has(id))];
    api!.updateScene({ elements: elements as unknown as OrderedExcalidrawElement[], captureUpdate: engine.CaptureUpdateAction.IMMEDIATELY });
  };
  /** Puts `sessions` to work on what is at `point`; on an item of their own where nothing is. */
  const attach = (sessions: readonly string[], point: Point) => {
    const host = hostAt(scene(), point);
    if (host) return put(changed([{ id: host.id, sessions: { add: sessions } }], scene()));
    const card: Item = { kind: "rectangle", x: point.x - CARD.w / 2, y: point.y - CARD.h / 2, ...CARD, sessions };
    put(drawn([card], scene()).elements);
  };
  const detach = (item: string, session: string) => put(changed([{ id: item, sessions: { remove: [session] } }], scene()));

  const pick = useCallback(
    (next: Tool) => {
      if (!api) return;
      if (next === NOTE) api.setActiveTool({ type: "custom", customType: NOTE });
      else if (next === "image") api.setActiveTool({ type: "image", insertOnCanvasDirectly: true });
      else api.setActiveTool({ type: next });
      frame.current?.querySelector<HTMLElement>(".excalidraw")?.focus();
    },
    [api],
  );

  /** Puts a note where the person clicked, ready to type in. */
  const addNote = (at: { readonly x: number; readonly y: number }) => {
    if (!api) return;
    const all = api.getSceneElementsIncludingDeleted();
    const item = { kind: "note", x: at.x - NOTE_SIZE / 2, y: at.y - NOTE_SIZE / 2, text: "", color } as const;
    const { elements, ids } = drawn([item], all as unknown as Element[]);
    api.updateScene({
      elements: [...all, ...(elements as unknown as typeof all)],
      appState: { selectedElementIds: { [ids[0]!]: true } },
      captureUpdate: engine.CaptureUpdateAction.IMMEDIATELY,
    });
    api.setActiveTool({ type: "selection" });
    // Excalidraw has no call for "edit this one's text": Enter on a selected shape is it.
    requestAnimationFrame(() =>
      frame.current?.querySelector(".excalidraw")?.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true })),
    );
  };

  const { Excalidraw, MainMenu } = engine;
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: a drop zone for the pointer, around the board that takes the keys.
    <div
      className={styles.board}
      data-whiteboard={thing}
      data-dark={dark ? "" : undefined}
      // Pi's mark for a view that keeps its own room: the board then runs to the edges of its pane.
      data-main-foot=""
      onKeyDownCapture={(event) => {
        if (isPrefixKey(event) && piTakes(event.nativeEvent)) {
          giveToPi(event);
          return;
        }
        const typing = event.target instanceof HTMLElement && event.target.closest("input, textarea, [contenteditable]");
        if (event.key !== "n" || typing || !draw || event.metaKey || event.ctrlKey || event.altKey) return;
        event.preventDefault();
        event.stopPropagation();
        pick(NOTE);
      }}
      onDragOverCapture={(event) => {
        if (!draw || !api || !carriesMentions(event.dataTransfer, SESSIONS)) return;
        // Before Excalidraw, which would take the drop for a file or a link.
        event.preventDefault();
        event.stopPropagation();
        event.dataTransfer.dropEffect = "copy";
        const point = pointOf(event);
        const host = hostAt(scene(), point);
        setTarget(host ? boxOf(host) : { x: point.x - CARD.w / 2, y: point.y - CARD.h / 2, width: CARD.w, height: CARD.h });
      }}
      onDragLeave={() => setTarget(undefined)}
      onDropCapture={(event) => {
        setTarget(undefined);
        if (!draw || !api || !carriesMentions(event.dataTransfer, SESSIONS)) return;
        event.preventDefault();
        event.stopPropagation();
        const sessions = (droppedMentions(event.dataTransfer)?.mentions ?? []).flatMap((mention) => sessionIn(mention) ?? []);
        if (sessions.length > 0) attach(sessions, pointOf(event));
      }}
      ref={frame}
    >
      <Excalidraw
        excalidrawAPI={setApi}
        initialData={start}
        isCollaborating
        viewModeEnabled={draw === undefined}
        theme={dark ? "dark" : "light"}
        UIOptions={UI}
        aiEnabled={false}
        onChange={(elements, state, files) => {
          sync.onChange(elements, state, files);
          const { type, customType } = state.activeTool;
          setTool(type === "custom" ? (customType as Tool) : (type as Tool));
          presence.scrolled();
          follow(state);
          const next = worked(elements as unknown as Element[]);
          setItems((now) => (JSON.stringify(now) === JSON.stringify(next) ? now : next));
        }}
        onPointerUpdate={({ pointer, button }) => presence.moved(pointer, button)}
        onPointerUp={(active, { origin }) => {
          if (active.type === "custom" && active.customType === NOTE) addNote(origin);
        }}
        onScrollChange={(x, y, zoom) => {
          follow({ scrollX: x, scrollY: y, zoom });
          presence.scrolled();
        }}
        onUserFollow={({ userToFollow, action }: OnUserFollowedPayload) => presence.follow(action === "FOLLOW" ? userToFollow.socketId : undefined)}
      >
        <MainMenu>
          <MainMenu.DefaultItems.SearchMenu />
          <MainMenu.DefaultItems.SaveAsImage />
          <MainMenu.DefaultItems.Export />
          <MainMenu.Item icon={<Worker mood="awake" />} aria-pressed={workers} onSelect={() => setWorkers(!workers)}>
            <span className={styles.choice}>
              {t("robots")}
              {workers && <CheckIcon />}
            </span>
          </MainMenu.Item>
          <MainMenu.DefaultItems.Help />
        </MainMenu>
      </Excalidraw>
      {followOwners}
      <SessionsLayer items={items} owners={owners} target={target} onDetach={draw && detach} />
      {items.length > 0 && <WaitingList items={items} owners={owners} />}
      {draw && (
        <StartPanel
          items={items}
          draw={draw}
          onDrop={(ids) =>
            put(
              changed(
                ids.map((id) => ({ id, task: "" })),
                scene(),
              ),
            )
          }
        />
      )}
      <FullScreen board={frame} />
      {draw && <Toolbar tool={tool} color={color} onPick={pick} onColor={setColor} />}
      {sync.error !== undefined && (
        <p className={styles.problem} role="status">
          {`${t("notSaved")} ${errorText(sync.error) ?? ""}`}
        </p>
      )}
    </div>
  );
}

/** A press Excalidraw would take from a key of two steps, such as Ctrl+Space Z: Space with a modifier, and any second step. */
const isPrefixKey = ({ key, ctrlKey, metaKey, altKey }: KeyboardEvent) =>
  (key === " " && (ctrlKey || metaKey || altKey)) || document.querySelector("[data-key-pending]") !== null;

/** Lets only Pi have a press: it listens on the window, behind Excalidraw. */
function giveToPi(event: KeyboardEvent) {
  event.preventDefault();
  event.stopPropagation();
  window.dispatchEvent(new window.KeyboardEvent("keydown", event.nativeEvent));
}

type Latest = { readonly api: ExcalidrawImperativeAPI | undefined; readonly rows: readonly Row[] };

/** Waits until the page draws what the board holds: it may just have opened, or the agent just have drawn. */
async function caughtUp(latest: () => Latest): Promise<ExcalidrawImperativeAPI | undefined> {
  for (let tries = 0; tries < 40; tries++) {
    await new Promise((next) => setTimeout(next, 50));
    const { api, rows } = latest();
    if (!api) continue;
    const drawn = new Map(api.getSceneElementsIncludingDeleted().map(({ id, version }) => [id, version]));
    if (rows.every(({ id, version, data }) => (drawn.get(id) ?? -1) >= version || data.includes('"isDeleted":true'))) return api;
  }
  return latest().api;
}

/** How far apart the dots are on screen: never so close that they turn into gray. */
function dotStep(zoom: number): number {
  let step = 24 * zoom;
  while (step < 14) step *= 2;
  return step;
}
