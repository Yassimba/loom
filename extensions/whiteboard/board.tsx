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
import {
  assigned,
  type Box,
  boxOf,
  type Color,
  type Element,
  hostAt,
  NOTE_SIZE,
  newElement,
  newNote,
  type Point,
  type Work,
  type Worked,
  worked,
} from "./src/elements.ts";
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
const SHARED_SESSION = "yassimba.shared-pis.session";
const SharedSubject = obj({ pi: str(), session: SessionId });
const SESSIONS = [SessionMention.name, SHARED_SESSION];
function sessionIn({ type, subject }: MentionPart): string | undefined {
  const schema = type === SessionMention.name ? SessionSubject : type === SHARED_SESSION ? SharedSubject : undefined;
  return schema && checkValue(schema, subject) === undefined ? (subject as { session: string }).session : undefined;
}
const CARD = { width: 280, height: 60 };
const cardAt = ({ x, y }: Point): Box => ({ x: x - CARD.width / 2, y: y - CARD.height / 2, ...CARD });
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

  // usePageSlot would redraw the board at every scroll step.
  const lastView = slotOf(useHost(), LastView, thing);
  const start = useMemo(() => {
    const view = lastView.read();
    return {
      elements: elementsOf(engine, rows),
      scrollToContent: view === null,
      appState: {
        ...(view && { scrollX: view.scrollX, scrollY: view.scrollY, zoom: { value: view.zoom as AppState["zoom"]["value"] } }),
        viewBackgroundColor: "transparent",
        currentItemRoughness: 0,
        currentItemFontFamily: 6,
        currentItemArrowType: "elbow",
        currentItemFillStyle: "solid",
        objectsSnapModeEnabled: true,
      } satisfies Partial<AppState>,
    };
  }, [engine]);

  const [items, setItems] = useState<readonly Worked[]>([]);
  const { owners, follow: followOwners } = useOwners(items);
  const [target, setTarget] = useState<Box>();

  const openedAt = useRef<Pick<AppState, "scrollX" | "scrollY" | "zoom">>(undefined);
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
    if (moved || lastView.read()) lastView.set({ scrollX, scrollY, zoom: zoom.value });
  };

  const pointOf = ({ clientX, clientY }: { readonly clientX: number; readonly clientY: number }): Point => {
    const { scrollX, scrollY, zoom, offsetLeft, offsetTop } = api!.getAppState();
    return { x: (clientX - offsetLeft) / zoom.value - scrollX, y: (clientY - offsetTop) / zoom.value - scrollY };
  };
  const scene = () => api!.getSceneElementsIncludingDeleted() as unknown as readonly Element[];
  const put = (elements: readonly Element[], appState: Partial<Pick<AppState, "selectedElementIds">> = {}) =>
    api!.updateScene({
      elements: elements as unknown as OrderedExcalidrawElement[],
      appState: appState as AppState,
      captureUpdate: engine.CaptureUpdateAction.IMMEDIATELY,
    });
  const assign = (items: readonly string[], work: Work) => put(scene().map((one) => (items.includes(one.id) ? assigned(one, work) : one)));
  const attach = (sessions: readonly string[], point: Point) => {
    const host = hostAt(scene(), point);
    if (host) return assign([host.id], { sessions: { add: sessions } });
    put([...scene(), newElement("rectangle", cardAt(point), { roundness: { type: 3 }, customData: { sessions } })]);
  };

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

  const addNote = ({ x, y }: Point) => {
    if (!api) return;
    const note = newNote({ x: x - NOTE_SIZE / 2, y: y - NOTE_SIZE / 2, width: NOTE_SIZE, height: NOTE_SIZE }, color);
    put([...scene(), note], { selectedElementIds: { [note.id]: true } });
    api.setActiveTool({ type: "selection" });
    // Excalidraw has no API to edit an element's text, so press Enter on the selected note.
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
      // Makes Pi let the board run to the edges of its pane.
      data-main-foot=""
      onKeyDownCapture={(event) => {
        if (startsTwoStepPiKey(event) && piTakes(event.nativeEvent)) {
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
        event.preventDefault();
        event.stopPropagation();
        event.dataTransfer.dropEffect = "copy";
        const point = pointOf(event);
        const host = hostAt(scene(), point);
        setTarget(host ? boxOf(host) : cardAt(point));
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
      <SessionsLayer
        items={items}
        owners={owners}
        target={target}
        onDetach={draw && ((item, session) => assign([item], { sessions: { remove: [session] } }))}
      />
      {items.length > 0 && <WaitingList items={items} owners={owners} />}
      {draw && <StartPanel items={items} draw={draw} onDrop={(ids) => assign(ids, { task: "" })} />}
      <FullScreen board={frame} />
      {draw && <Toolbar tool={tool} color={color} onPick={pick} onColor={setColor} />}
      {(sync.error !== undefined || sync.isTooBig) && (
        <p className={styles.problem} role="status">
          {sync.error !== undefined ? `${t("notSaved")} ${errorText(sync.error) ?? ""}` : t("tooBig")}
        </p>
      )}
    </div>
  );
}

const startsTwoStepPiKey = ({ key, ctrlKey, metaKey, altKey }: KeyboardEvent) =>
  (key === " " && (ctrlKey || metaKey || altKey)) || document.querySelector("[data-key-pending]") !== null;

/** Sends the press to Pi only. Pi listens on the window, after Excalidraw. */
function giveToPi(event: KeyboardEvent) {
  event.preventDefault();
  event.stopPropagation();
  window.dispatchEvent(new window.KeyboardEvent("keydown", event.nativeEvent));
}

type Latest = { readonly api: ExcalidrawImperativeAPI | undefined; readonly rows: readonly Row[] };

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

function dotStep(zoom: number): number {
  let step = 24 * zoom;
  while (step < 14) step *= 2;
  return step;
}
