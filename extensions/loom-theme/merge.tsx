// Two areas of a session made one by dragging the line between them, and put side by side again (merge.ts has the
// rules). `withMerge` draws Pi's own pane layout (`PaneLayout`, taken from the page's components as web.tsx registers
// this in its place) with one difference in what it tells its host: a line let go where it squeezes a side becomes the
// moves of that side's tabs into the other. While it would, the two sides are marked (`data-frame-merge`: `goes`,
// `stays`) for the stylesheet. Only a session's area merges (the layout holding the chat); any other is Pi's as it is.
//
// The drag itself stays Pi's: `followLine` only listens beside it, from the press on, so it knows the side squeezed
// by the time Pi hands over the resize that ends the drag. Escape or a pointer taken away squeezes nothing, and Pi
// keeps the size reached, as it does without this.

import { type SessionTabs, useSessionTabs } from "@earendil-works/pi-roam/v1/web/coding";
import { applyPaneEdit, type PaneEdit, type PaneLayoutProps, type PaneNode } from "@earendil-works/pi-roam/v1/web/layout";
import { type ComponentType, useCallback, useEffect, useRef, useState } from "react";
import { areas } from "./area.tsx";
import { ALONE, CHAT, mergeOf, openedOf, type Side, squeezed, standsOf } from "./merge.ts";

type Layout = ComponentType<PaneLayoutProps>;

/** Pi's pane layout `BuiltIn`, a session's two areas merging where the line between them is dragged to an edge. */
export function withMerge(BuiltIn: Layout): Layout {
  return function Panes(props: PaneLayoutProps) {
    const tabs = useSessionTabs();
    // A layout inside one of the session's views reads the same tabs, but holds no chat.
    return tabs !== undefined && props.panes.some(({ pane }) => pane === CHAT) ? (
      <Merging BuiltIn={BuiltIn} layout={props} tabs={tabs} />
    ) : (
      <BuiltIn {...props} />
    );
  };
}

/** The host's `tree`, the `edits` its views opened since ask for, and the tree with them (`shown`). */
type Settled = { readonly tree: PaneNode; readonly edits: readonly PaneEdit[]; readonly shown: PaneNode };

function Merging({ BuiltIn, tabs, layout }: { readonly BuiltIn: Layout; readonly tabs: SessionTabs; readonly layout: PaneLayoutProps }) {
  const { tree, focused, onChange: change } = layout;
  // What a view opened since the last tree makes of this one, drawn at once and handed to the host after: Pi's own
  // place for it is never drawn, so nothing is drawn anew that only seemed to move. The way to keep a value that
  // follows a prop is React's: set while rendering, on a change only.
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
    // The focus was on a tab now out of sight: to the one that shows, in place, as a press in it moves it.
    if (focused !== undefined && merge.went.includes(focused)) layout.onFocus(merge.shows, { by: "press" });
  };
  // After the host's own effects, which settle the tree it applies them to.
  useEffect(() => arrange(settled.edits), [settled, arrange]);
  const { shown } = settled;
  useEffect(() => {
    // A hide the bar asked for while another view had the focus: done now that the chat has it.
    if (tabs.shown === CHAT && areas.take(area, Date.now())) arrange(ALONE);
    const stands = standsOf(
      shown,
      tabs.views.map((view) => view.pane),
    );
    return areas.link(area, tabs, { ...stands, grid: { tree: shown, arrange } });
  }, [area, tabs, shown, arrange]);
  return <BuiltIn {...layout} onChange={onChange} tree={shown} />;
}

/** How far (px) Pi lets a pointer move before it drags. */
const DRAG_START = 6;

/** Marks a side of the line while letting go would merge the two: `goes`, or `stays`. */
const MARK = "data-frame-merge";

/**
 * Keeps in `line` the side squeezed while a line between two side-by-side areas of `area` is dragged, and marks both
 * sides meanwhile; the answer stops it. Its listeners are on the window before Pi's own of the same drag, so `line` is
 * right when Pi acts on the release, and it is taken back once Pi has.
 */
function followLine(area: SessionTabs["area"], line: { current: Side | undefined }): () => void {
  let stop = () => {};
  const press = (event: PointerEvent) => {
    const at = event.target instanceof Element ? event.target : null;
    const divider = at?.closest('[data-pane-divider][data-direction="row"]');
    const [first, second] = [divider?.previousElementSibling, divider?.nextElementSibling];
    if (event.button !== 0 || !first || !second) return;
    // The area's own layout, not one inside a view.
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
      // After Pi's own listener of this release.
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
