// Swipe a chat's row in the sidebar to archive it, to the right or, on a trackpad, either way: Pi's own Archive, as in the row's menu. Undo shows for
// a few seconds after. It works on Pi's rows and on those of Threads.

import { Button } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ArchiveIcon, createPortal, ErrorLine, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { RailModel, RailRow, RailRowView } from "@earendil-works/pi-roam/v1/web/coding";
import { type ComponentProps, type ComponentType, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { messages } from "./messages.ts";
import { slideBack, trackSwipes } from "./swipe.ts";
import { type ChatRow, isChat } from "./unread.tsx";

/** How long (ms) Undo shows. */
const UNDO = 6000;

const MAC = /Mac|iP/.test(navigator.platform);

const isUndoKey = (event: KeyboardEvent) =>
  event.key.toLowerCase() === "z" && (MAC ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey) && !event.shiftKey && !event.altKey;

/** The chats the sidebar draws: an element only has its chat's id. */
const drawn = new Map<WorkspaceId, RailRow>();

/** Sidebar row `Row`, known to the swipe while it is drawn. */
export function withSwipe(Row: ComponentType<ComponentProps<typeof RailRowView>>): ComponentType<ComponentProps<typeof RailRowView>> {
  return function SwipedRow(props) {
    const { row } = props;
    useLayoutEffect(() => {
      drawn.set(row.workspace, row);
      return () => {
        if (drawn.get(row.workspace) === row) drawn.delete(row.workspace);
      };
    }, [row]);
    return <Row {...props} />;
  };
}

/** The line `target` is in, of a chat's row. */
function lineAt(target: EventTarget | null): HTMLElement | undefined {
  if (!(target instanceof Element)) return undefined;
  const line = target.closest("[data-threads-row]") ?? target.closest("[data-coding-item-of='session'], [data-coding-pinned-item]")?.firstElementChild;
  return line instanceof HTMLElement && line.contains(target) && chatOf(line) !== undefined ? line : undefined;
}

function chatOf(line: HTMLElement): ChatRow | undefined {
  const id = line.querySelector<HTMLElement>("[data-coding-row]")?.dataset["codingRow"];
  const row = drawn.get(id as WorkspaceId);
  return row !== undefined && isChat(row) ? row : undefined;
}

type Swiped = { readonly line: HTMLElement; readonly row: ChatRow; readonly released: boolean };
/** What the last swipe left to say, at the foot of the list. */
type Said = { readonly row: ChatRow; readonly rail: Element; readonly error?: string };

export function RowSwipe({ model }: { readonly model: RailModel }) {
  const [swiped, setSwiped] = useState<Swiped>();
  const [said, setSaid] = useState<Said>();
  // One at a time, also while a row slides back.
  const busy = useRef(false);
  const back = useEffectEvent((line: HTMLElement) =>
    slideBack(line, () => {
      busy.current = false;
      setSwiped(undefined);
    }),
  );
  useEffect(() => {
    const rail = document.querySelector<HTMLElement>("[data-coding-rail]");
    if (rail === null) return;
    return trackSwipes(rail, {
      lineAt: (target) => (busy.current ? undefined : lineAt(target)),
      onStart: (line) => {
        const row = chatOf(line);
        if (row === undefined) return;
        busy.current = true;
        setSaid(undefined);
        setSwiped({ line, row, released: false });
      },
      onEnd: (line, archive) => {
        if (archive) setSwiped((last) => last && { ...last, released: true });
        else back(line);
      },
    });
  }, []);
  return (
    <>
      {swiped === undefined ? null : (
        <Archiving
          {...swiped}
          key={swiped.row.workspace}
          model={model}
          onEnd={(error) => {
            const { line, row } = swiped;
            // Before the row goes: it takes its place in the page with it.
            const rail = document.querySelector("[data-coding-rail]");
            if (rail !== null) setSaid({ row, rail, ...(error === undefined ? {} : { error }) });
            // An archived row leaves the list by itself.
            if (error !== undefined) return back(line);
            busy.current = false;
            setSwiped(undefined);
          }}
        />
      )}
      {said === undefined ? null : createPortal(<Foot {...said} key={said.row.workspace} model={model} onEnd={() => setSaid(undefined)} />, said.rail)}
    </>
  );
}

const LOADING = { kind: "loading" } as const;

/** What shows behind a pushed row; archives its chat once `released`. */
function Archiving({ line, row, released, model: { menus }, onEnd }: Swiped & { readonly model: RailModel; readonly onEnd: (error?: string) => void }) {
  const { t } = useMessages(messages);
  const action = useAction();
  const { own, parent } = menus.levelsOf(row);
  const menu = menus.menu(row, { own: menus.source.useFacts(own), parent: menus.source.useFacts(parent), sessions: LOADING });
  const archive = useEffectEvent(async () => {
    const item = menu.kind === "ready" ? menu.end.find(({ id }) => id === "pi.coding.archive") : undefined;
    if (item?.kind !== "run") return onEnd(menu.kind === "failed" ? menu.error : t("cantArchive"));
    const result = await action.run((ctx) => item.run(ctx));
    onEnd(result.kind === "failed" ? result.error : undefined);
  });
  const ready = released && menu.kind !== "loading";
  useEffect(() => {
    if (ready) void archive();
  }, [ready]);
  return createPortal(
    <div aria-hidden data-frame-swipe-under="">
      <ArchiveIcon />
    </div>,
    line,
  );
}

/** That a chat is archived, with Undo, or why it is not. */
function Foot({ row, error, model, onEnd }: Said & { readonly model: RailModel; readonly onEnd: () => void }) {
  const { t } = useMessages(messages);
  const action = useAction();
  const place = model.source.useFacts(row.path.at(-2));
  const move = place.kind === "ready" ? place.value.may.move : undefined;
  const end = useEffectEvent(onEnd);
  const waits = action.pending || action.error !== undefined;
  useEffect(() => {
    if (waits) return;
    const timer = setTimeout(() => end(), UNDO);
    return () => clearTimeout(timer);
  }, [waits]);
  const undo = async () => {
    const result = await action.run(async (ctx) => {
      await move?.archiveWorkspace({ workspace: row.workspace, archived: false }, ctx);
    });
    if (result.kind !== "failed") onEnd();
  };
  const offers = error === undefined && move !== undefined;
  const undoByKey = useEffectEvent((event: KeyboardEvent) => {
    if (!isUndoKey(event) || !offers) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!action.pending) void undo();
  });
  useEffect(() => {
    // Undo is for what was done last: typing, or a press outside the sidebar, gives the key back to the page.
    const stop = new AbortController();
    const options = { capture: true, signal: stop.signal };
    window.addEventListener("keydown", undoByKey, options);
    window.addEventListener("input", () => stop.abort(), options);
    window.addEventListener(
      "pointerdown",
      ({ target }) => {
        if (!(target instanceof Element && target.closest("[data-coding-rail]"))) stop.abort();
      },
      options,
    );
    return () => stop.abort();
  }, []);
  return (
    <div data-frame-swipe-foot="" role="status">
      {error === undefined ? <span>{t("archivedChat", row.name)}</span> : <ErrorLine text={error} />}
      {!offers ? null : (
        <Button aria-keyshortcuts={MAC ? "Meta+Z" : "Control+Z"} hierarchy="tertiary" onClick={() => void undo()} pending={action.pending}>
          {t("undo")}
        </Button>
      )}
      <ErrorLine text={action.error} />
    </div>
  );
}
