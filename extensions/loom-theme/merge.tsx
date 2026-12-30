// Wraps Pi's pane layout: dragging the line between two areas of a session far to one side merges them. Pi still does the drag.
// `followLine` only watches it, and the resize that Pi reports at the end becomes a merge. If the drag is cancelled, Pi keeps the size.

import { type SessionTabs, useSessionTabs } from "@earendil-works/pi-roam/v1/web/coding";
import { applyPaneEdit, type PaneEdit, type PaneLayoutProps, type PaneNode } from "@earendil-works/pi-roam/v1/web/layout";
import { type ComponentType, useCallback, useEffect, useRef, useState } from "react";
import { areas } from "./area.tsx";
import { ALONE, CHAT, mergeOf, openedOf, type Side, squeezed, standsOf } from "./merge.ts";

type Layout = ComponentType<PaneLayoutProps>;

export function withMerge(BuiltIn: Layout): Layout {
  return function Panes(props: PaneLayoutProps) {
    const tabs = useSessionTabs();
    // A layout inside a view gets the same tabs, but doesn't hold the chat.
    return tabs !== undefined && props.panes.some(({ pane }) => pane === CHAT) ? (
      <Merging BuiltIn={BuiltIn} layout={props} tabs={tabs} />
    ) : (
      <BuiltIn {...props} />
    );
  };
}

/** `edits` puts new views in place in the host's `tree`; `shown` is the result. */
type Settled = { readonly tree: PaneNode; readonly edits: readonly PaneEdit[]; readonly shown: PaneNode };

function Merging({ BuiltIn, tabs, layout }: { readonly BuiltIn: Layout; readonly tabs: SessionTabs; readonly layout: PaneLayoutProps }) {
  const { tree, focused, onChange: change } = layout;
  // Draw the fixed tree at once and send the edits to the host after. Otherwise new views would first flash in Pi's own place.
  // Setting state while rendering is React's way to follow a prop.
  const [settled, settle] = useState<Settled>({ tree, edits: [], shown: tree });
  if (settled.tree !== tree) {
    const edits = openedOf(settled.tree, tree, focused);
    settle({ tree, edits, shown: edits.reduce(applyPaneEdit, tree) });
  }
  const arrange = useCallback(
    (edits: readonly PaneEdit[]) => {
      for (const edit of edits) change(edit);
    },
    [change],
  );
  const line = useRef<Side | undefined>(undefined);
  const { area } = tabs;
  useEffect(() => followLine(area, line), [area]);
  const onChange = (edit: PaneEdit) => {
    const side = line.current;
    const merge = edit.kind === "resize" && side !== undefined ? mergeOf(tree, edit, side) : undefined;
    if (merge === undefined) return change(edit);
    arrange(merge.edits);
    // The focused tab is now hidden, so focus the one that shows.
    if (focused !== undefined && merge.went.includes(focused)) layout.onFocus(merge.shows, { by: "press" });
  };
  // In an effect, so the host already has the tree that these edits are for.
  useEffect(() => arrange(settled.edits), [settled, arrange]);
  const { shown } = settled;
  useEffect(() => {
    // The title bar asked for a hide, which had to wait until the chat had the focus.
    if (tabs.shown === CHAT && areas.take(area, Date.now())) arrange(ALONE);
    const stands = standsOf(
      shown,
      tabs.views.map((view) => view.pane),
    );
    return areas.link(area, tabs, { ...stands, grid: { tree: shown, arrange } });
  }, [area, tabs, shown, arrange]);
  return <BuiltIn {...layout} onChange={onChange} tree={shown} />;
}

/** Pi starts a drag after this many px. */
const DRAG_START = 6;

/** For `layout.css`, while letting go would merge: `goes` or `stays`. */
const MARK = "data-frame-merge";

/**
 * Sets `line` to the side that would merge, and marks both sides. Its listeners capture on the window, so they run before Pi's.
 * Call the result to stop.
 */
function followLine(area: SessionTabs["area"], line: { current: Side | undefined }): () => void {
  let stop = () => {};
  const press = (event: PointerEvent) => {
    const at = event.target instanceof Element ? event.target : null;
    const divider = at?.closest('[data-pane-divider][data-direction="row"]');
    const [first, second] = [divider?.previousElementSibling, divider?.nextElementSibling];
    if (event.button !== 0 || !first || !second) return;
    // Ignore layouts inside a view.
    if (divider?.closest("[data-pane-layout]") !== area.current?.querySelector("[data-pane-layout]")) return;
    stop();
    const { pointerId, clientX } = event;
    const widths = [first.getBoundingClientRect().width, second.getBoundingClientRect().width] as const;
    const set = (side: Side | undefined) => {
      if (side === line.current) return;
      line.current = side;
      for (const [cell, its] of [[first, "first"] as const, [second, "second"] as const]) {
        if (side === undefined) cell.removeAttribute(MARK);
        else cell.setAttribute(MARK, side === its ? "goes" : "stays");
      }
    };
    const move = (next: PointerEvent) => {
      if (next.pointerId !== pointerId) return;
      const moved = next.clientX - clientX;
      set(Math.abs(moved) < DRAG_START ? undefined : squeezed(...widths, moved));
    };
    const up = (next: PointerEvent) => {
      if (next.pointerId !== pointerId) return;
      detach();
      stop = () => {};
      // Wait until Pi has handled this release.
      setTimeout(() => set(undefined));
    };
    const cancel = (next: PointerEvent) => {
      if (next.pointerId === pointerId) stop();
    };
    const key = (next: KeyboardEvent) => {
      if (next.key === "Escape") stop();
    };
    const detach = () => {
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", cancel, true);
      window.removeEventListener("keydown", key, true);
    };
    stop = () => {
      detach();
      set(undefined);
    };
    window.addEventListener("pointermove", move, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", cancel, true);
    window.addEventListener("keydown", key, true);
  };
  window.addEventListener("pointerdown", press, true);
  return () => {
    window.removeEventListener("pointerdown", press, true);
    stop();
  };
}
