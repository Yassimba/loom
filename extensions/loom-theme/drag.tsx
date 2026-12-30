// Dragging the sidebar's rows: a chat among chats, a project among projects or a pin among pins to put it there; a chat
// onto a project, or between its chats, to move it there, and past the rows to take it out. Pi's rows are links that
// drag already (a row dropped on the chat field becomes a mention); this only gives them places to drop in the sidebar.

import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { arr, map, str } from "@earendil-works/pi-roam/v1";
import { createPortal, ErrorLine, plugin, useNarrowViewport, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import type { RailRow } from "@earendil-works/pi-roam/v1/web/coding";
import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import { MoveChat } from "./move.tsx";
import { type Kind, listOf, type Orders, orderCss, placed } from "./order.ts";

/** The order the person dragged the rows into, on this device. */
const Order = plugin("yassimba.loom-theme").pageSlot<Orders>("order", {
  initial: {},
  stored: { version: 1, schema: map(arr(str())) },
});

/** The mounted sidebar's orders, for its row menus: their items run outside any component. */
export const mounted: { orders: Orders; reset: (list: string) => void } = { orders: {}, reset: () => {} };

/** The list `row` is in, where the person arranged it. */
export function arrangedList(row: RailRow): string | undefined {
  if (row.kind !== "workspace") return undefined;
  const pinned = row.presence.kind === "present" && row.presence.marks["pi.coding.pinned"] === true;
  const kind = pinned ? "pinned" : row.workspaceKind === "pi.sessions.session" ? "session" : "place";
  const list = listOf(kind, pinned ? "" : (row.path.at(-2) ?? ""));
  return list in mounted.orders ? list : undefined;
}

/** A row's item: the row and all that is open below it. */
type Item = {
  readonly element: HTMLElement;
  readonly kind: Kind;
  readonly id: WorkspaceId;
  /** The place it is listed in; "" for a pin. */
  readonly place: WorkspaceId | "";
};

/** What dropping here does, and where it shows: a line between two rows, or a frame around one. */
type Drop = {
  /** The place the chat moves to. */
  readonly to?: WorkspaceId;
  /** The list the row stands in, as it is after the drop. */
  readonly list?: { readonly name: string; readonly ids: readonly string[] };
  readonly mark: Mark;
};

type Mark = {
  readonly into: boolean;
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
};

/** The chat, project or pin `target` is in, if any. */
function itemAt(target: Element): Item | undefined {
  const element = target.closest<HTMLElement>("[data-coding-item-of], [data-coding-pinned-item]");
  if (element === null) return undefined;
  const { codingPinnedItem: pinned, codingItem: id, codingItemOf: kind } = element.dataset;
  if (pinned !== undefined) return { element, kind: "pinned", id: pinned as WorkspaceId, place: "" };
  const place = element.parentElement?.closest<HTMLElement>("[data-coding-level]")?.dataset["codingLevel"];
  if (id === undefined || place === undefined) return undefined;
  return {
    element,
    kind: kind === "session" ? "session" : "place",
    id: id as WorkspaceId,
    place: place as WorkspaceId,
  };
}

/** The rows of `kind` in `list`, from top to bottom. */
function listed(list: Element | null, kind: Kind): readonly Item[] {
  const top = ({ element }: Item) => element.getBoundingClientRect().top;
  return [...(list?.children ?? [])]
    .flatMap((child) => {
      const item = itemAt(child);
      return item?.element === child && item.kind === kind ? [item] : [];
    })
    .sort((a, b) => top(a) - top(b));
}

/** Dropping `from` above or below `item`, whichever half `y` is in; nothing where that leaves it where it is. */
function beside(from: Item, item: Item, y: number): Drop | undefined {
  const box = item.element.getBoundingClientRect();
  const below = y > box.top + box.height / 2;
  const ids = listed(item.element.parentElement, item.kind).map(({ id }) => id);
  const next = placed(ids, from.id, below ? ids[ids.indexOf(item.id) + 1] : item.id);
  const stays = from.kind === item.kind && from.place === item.place;
  if (stays && next.every((id, at) => id === ids[at])) return undefined;
  const row = item.element.firstElementChild;
  const inset = row === null ? 0 : Number.parseFloat(getComputedStyle(row).paddingInlineStart) || 0;
  return {
    ...(stays || item.place === "" ? {} : { to: item.place }),
    list: { name: listOf(item.kind, item.place), ids: next },
    mark: {
      into: false,
      left: box.left + inset,
      top: below ? box.bottom : box.top,
      width: box.width - inset,
      height: 0,
    },
  };
}

/** What dropping `from` on `target` does, the pointer at `y`; nothing where it can't be dropped. */
function dropAt(from: Item, target: Element, y: number): Drop | undefined {
  if (from.kind !== "session") {
    // Among its own: what is open inside a project counts as the project.
    const own = listed(from.element.parentElement, from.kind).find(({ element }) => element.contains(target));
    if (own !== undefined) return beside(from, own, y);
    if (from.kind === "place") return undefined;
  }
  const item = itemAt(target);
  if (item?.kind === "place") {
    if (item.id === from.place) return undefined;
    const { left, top, width, height } = (item.element.firstElementChild ?? item.element).getBoundingClientRect();
    return { to: item.id, mark: { into: true, left, top, width, height } };
  }
  if (from.kind === "pinned") return undefined;
  if (item?.kind === "session") return beside(from, item, y);
  // Past the rows: out of its project, below the root's chats.
  const root = document.querySelector<HTMLElement>("[data-coding-places] > [data-coding-level]");
  const rows = root?.querySelector(":scope > ul");
  const to = root?.dataset["codingLevel"] as WorkspaceId | undefined;
  if (!rows || to === undefined || to === from.place || target.closest(ELSEWHERE) !== null) return undefined;
  const last = listed(rows, "session").at(-1);
  if (last !== undefined) return beside(from, last, Number.POSITIVE_INFINITY);
  const { left, top, width } = rows.getBoundingClientRect();
  return { to, mark: { into: false, left, top, width, height: 0 } };
}

/** The sidebar's parts that take no chat. */
const ELSEWHERE = "[data-coding-rail-actions], [data-coding-pinned], [data-coding-archive], [data-coding-rail-foot], [data-coding-things-label]";

/**
 * After a drag, WebKit keeps some rows looking pointed at until the pointer passes them again. Putting such a row back
 * where it is clears it.
 */
function unhover({ target }: Event) {
  for (const row of document.querySelectorAll("[data-coding-sidebar] li > :first-child:hover"))
    if (!(target instanceof Node && row.contains(target))) row.parentNode?.insertBefore(row, row.nextSibling);
}

export function RowDrag() {
  const narrow = useNarrowViewport();
  const [orders, setOrders] = usePageSlot(Order);
  const [mark, setMark] = useState<Mark>();
  const [move, setMove] = useState<{
    readonly chat: WorkspaceId;
    readonly to: WorkspaceId;
    readonly list: Drop["list"];
  }>();
  const [error, setError] = useState<string>();
  const arrange = useCallback(
    (list: Drop["list"]) => {
      if (list !== undefined) setOrders((last) => ({ ...last, [list.name]: list.ids }));
    },
    [setOrders],
  );
  useLayoutEffect(() => {
    // Pi's page takes no inline <style>.
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(orderCss(orders));
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    return () => {
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter((each) => each !== sheet);
    };
  }, [orders]);
  useEffect(() => {
    mounted.orders = orders;
    mounted.reset = (list) => setOrders((last) => Object.fromEntries(Object.entries(last).filter(([name]) => name !== list)));
  }, [orders, setOrders]);
  useEffect(() => {
    if (narrow) return;
    let from: Item | undefined;
    const end = () => {
      if (from !== undefined) document.addEventListener("pointermove", unhover, { once: true });
      from = undefined;
      setMark(undefined);
    };
    const start = (event: DragEvent) => {
      end();
      const row = event.target instanceof Element ? event.target.closest("[data-coding-row]") : null;
      if (row === null || event.dataTransfer === null) return;
      from = itemAt(row);
      // Pi's rows only offer a copy, for the chat field.
      if (from !== undefined) event.dataTransfer.effectAllowed = "copyMove";
    };
    const over = (event: DragEvent) => {
      if (from === undefined || event.dataTransfer === null || !(event.target instanceof Element)) return;
      const inside = event.target.closest("[data-coding-sidebar]") !== null;
      const drop = inside ? dropAt(from, event.target, event.clientY) : undefined;
      setMark((last) => (sameMark(last, drop?.mark) ? last : drop?.mark));
      if (!inside) return;
      // Also where nothing can be dropped: the browser would follow the row's link there.
      event.preventDefault();
      event.dataTransfer.dropEffect = drop === undefined ? "none" : "move";
    };
    const drop = (event: DragEvent) => {
      const chat = from;
      end();
      if (chat === undefined || !(event.target instanceof Element)) return;
      if (event.target.closest("[data-coding-sidebar]") === null) return;
      event.preventDefault();
      const drop = dropAt(chat, event.target, event.clientY);
      if (drop === undefined) return;
      setError(undefined);
      if (drop.to !== undefined) setMove({ chat: chat.id, to: drop.to, list: drop.list });
      else arrange(drop.list);
    };
    document.addEventListener("dragstart", start);
    document.addEventListener("dragover", over);
    document.addEventListener("drop", drop);
    document.addEventListener("dragend", end);
    return () => {
      document.removeEventListener("dragstart", start);
      document.removeEventListener("dragover", over);
      document.removeEventListener("drop", drop);
      document.removeEventListener("dragend", end);
      document.removeEventListener("pointermove", unhover);
    };
  }, [narrow, arrange]);
  return (
    <>
      {mark === undefined
        ? null
        : createPortal(
            <div
              data-frame-drop={mark.into ? "into" : "line"}
              style={{
                left: mark.left,
                top: mark.top,
                width: mark.width,
                height: mark.into ? mark.height : undefined,
              }}
            />,
            document.body,
          )}
      {move === undefined ? null : (
        <MoveChat
          chat={move.chat}
          key={`${move.chat} ${move.to}`}
          onEnd={(why) => {
            setMove(undefined);
            setError(why);
          }}
          onMoved={() => arrange(move.list)}
          to={move.to}
        />
      )}
      <ErrorLine text={error} />
    </>
  );
}

function sameMark(a: Mark | undefined, b: Mark | undefined): boolean {
  return a?.into === b?.into && a?.top === b?.top && a?.left === b?.left && a?.width === b?.width && a?.height === b?.height;
}
