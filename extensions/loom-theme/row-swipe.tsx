// Swipe a chat in the sidebar to archive it, in Pi's own list and in Threads. A trackpad archives at once, either way. A finger
// swipes right, then taps the Archive button.

import { Button } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ArchiveIcon, createPortal, ErrorLine, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { RailModel, RailRow, RailRowView } from "@earendil-works/pi-roam/v1/web/coding";
import { type ComponentProps, type ComponentType, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { messages } from "./messages.ts";
import { type Outcome, slideAway, slideBack, trackSwipes } from "./swipe.ts";
import { type ChatRow, isChat } from "./unread.tsx";

/** How long (ms) Undo stays. */
const UNDO = 6000;

const MAC = /Mac|iP/.test(navigator.platform);

const isUndoKey = (event: KeyboardEvent) =>
  event.key.toLowerCase() === "z" && (MAC ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey) && !event.shiftKey && !event.altKey;

/** The page's elements only have a chat's id, so this finds its row. */
const drawn = new Map<WorkspaceId, RailRow>();

/** Records each drawn row in `drawn`. */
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

/** The chat row that `target` is in, without what is open below it. */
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

/** `outcome`: none while the row follows the swipe. */
type Swiped = { readonly line: HTMLElement; readonly row: ChatRow; readonly outcome?: Outcome };
/** The message after a swipe, at the foot of the list. */
type Said = { readonly row: ChatRow; readonly rail: Element; readonly error?: string };

export function RowSwipe({ model }: { readonly model: RailModel }) {
  const [swiped, setSwiped] = useState<Swiped>();
  const [said, setSaid] = useState<Said>();
  // Allow one swipe at a time, and wait until a row is back in place.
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
      lineAt: (target) => {
        const line = lineAt(target);
        return busy.current && line?.dataset["frameSwipe"] !== "open" ? undefined : line;
      },
      onStart: (line) => {
        const row = chatOf(line);
        if (row === undefined) return;
        busy.current = true;
        setSaid(undefined);
        setSwiped({ line, row });
      },
      onEnd: (line, outcome) => {
        if (outcome === "back") back(line);
        else setSwiped((last) => last && { ...last, outcome });
      },
    });
  }, []);
  const open = swiped?.outcome === "open" ? swiped.line : undefined;
  // A tap or a scroll anywhere but on the Archive button closes the row again. On the row itself, the tap does nothing else.
  useEffect(() => {
    if (open === undefined) return;
    const stop = new AbortController();
    const options = { capture: true, signal: stop.signal };
    const close = () => {
      stop.abort();
      back(open);
    };
    const inRow = ({ target }: Event) => target instanceof Node && open.contains(target);
    window.addEventListener("pointerdown", (event) => inRow(event) || close(), options);
    window.addEventListener("scroll", close, options);
    window.addEventListener(
      "click",
      (event) => {
        if (!inRow(event) || (event.target instanceof Element && event.target.closest("[data-frame-swipe-under]"))) return;
        event.preventDefault();
        event.stopPropagation();
        close();
      },
      options,
    );
    return () => stop.abort();
  }, [open]);
  return (
    <>
      {swiped === undefined ? null : (
        <Archiving
          {...swiped}
          key={swiped.row.workspace}
          model={model}
          onArchive={() => {
            slideAway(swiped.line);
            setSwiped({ ...swiped, outcome: "archive" });
          }}
          onEnd={(error) => {
            const { line, row } = swiped;
            // Now, because the message must outlive the row.
            const rail = document.querySelector("[data-coding-rail]");
            if (rail !== null) setSaid({ row, rail, ...(error === undefined ? {} : { error }) });
            // An archived row leaves the list without help.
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

type ArchivingProps = Swiped & { readonly model: RailModel; readonly onArchive: () => void; readonly onEnd: (error?: string) => void };

/** Draws the Archive button behind a swiped row. Archives the chat once that is the `outcome`. */
function Archiving({ line, row, outcome, model: { menus }, onArchive, onEnd }: ArchivingProps) {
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
  const ready = outcome === "archive" && menu.kind !== "loading";
  useEffect(() => {
    if (ready) void archive();
  }, [ready]);
  return createPortal(
    <div data-frame-swipe-under="">
      <button onClick={onArchive} type="button">
        <ArchiveIcon />
        <span>{t("archive")}</span>
      </button>
    </div>,
    line,
  );
}

/** Says that the chat is archived, with Undo, or shows the error. */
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
    // Typing, or a click outside the sidebar, gives the undo key back to the page.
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
