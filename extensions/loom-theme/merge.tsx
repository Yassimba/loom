// Wraps Pi's pane layout: dragging the line between two areas of a session far to one side merges them. Pi still does the drag.
// `followLine` only watches it, and the resize that Pi reports at the end becomes a merge. If the drag is cancelled, Pi keeps the size.

import { type SessionTabs, useSessionTabs } from "@earendil-works/pi-roam/v1/web/coding";
import { applyPaneEdit, type PaneEdit, type PaneLayoutProps, type PaneNode } from "@earendil-works/pi-roam/v1/web/layout";
import { DragGesture } from "@use-gesture/vanilla";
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

/** Sets `line` to the side that would merge, and marks both sides. Call the result to stop. */
function followLine(area: SessionTabs["area"], line: { current: Side | undefined }): () => void {
  let drop = () => {};
  const drag = new DragGesture(
    // On the window, to run before Pi's listeners.
    window,
    ({ first, last, cancel, canceled, event, initial, xy, memo }): Sides | undefined => {
      const sides: Sides | undefined = first ? sidesAt(event.target, area.current) : memo;
      if (sides === undefined) {
        cancel();
        return undefined;
      }
      const { cells, widths } = sides;
      const set = (side: Side | undefined) => {
        line.current = side;
        for (const [at, cell] of cells.entries()) {
          if (side === undefined) cell.removeAttribute(MARK);
          else cell.setAttribute(MARK, side === (at === 0 ? "first" : "second") ? "goes" : "stays");
        }
      };
      drop = () => {
        set(undefined);
        cancel();
      };
      // After a release, wait until Pi has handled it.
      if (last && !canceled && event.type === "pointerup") setTimeout(() => set(undefined));
      else if (last) set(undefined);
      else {
        const moved = xy[0] - initial[0];
        set(Math.abs(moved) < DRAG_START ? undefined : squeezed(...widths, moved));
      }
      return sides;
    },
    { eventOptions: { capture: true }, pointer: { capture: false, keys: false } },
  );
  const key = ({ key }: KeyboardEvent) => {
    if (key === "Escape") drop();
  };
  window.addEventListener("keydown", key, true);
  return () => {
    window.removeEventListener("keydown", key, true);
    drag.destroy();
    drop();
  };
}

/** The two sides of a line, with their widths when the drag began. */
type Sides = { readonly cells: readonly Element[]; readonly widths: readonly [number, number] };

function sidesAt(target: EventTarget | null, area: Element | null): Sides | undefined {
  const divider = target instanceof Element ? target.closest('[data-pane-divider][data-direction="row"]') : null;
  const [first, second] = [divider?.previousElementSibling, divider?.nextElementSibling];
  // Ignore layouts inside a view.
  if (!first || !second || divider?.closest("[data-pane-layout]") !== area?.querySelector("[data-pane-layout]")) return undefined;
  return { cells: [first, second], widths: [first.getBoundingClientRect().width, second.getBoundingClientRect().width] };
}
