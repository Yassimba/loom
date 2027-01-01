import type { PaneId } from "@earendil-works/pi-roam/v1/web/layout";
import { groupOf } from "@earendil-works/pi-roam/v1/web/layout";
import { useEffect, useMemo } from "react";
import { usePaneGrid } from "../loom-theme/pane-grid.tsx";

export type Direction = "below" | "right";

type Put = (direction: Direction) => void;
let inUse: Put | undefined;

export const putNextViewIfPaneInUse: Put = (direction) => inUse?.(direction);

export function usePutNextView(pane: PaneId | undefined, focused: boolean): Put {
  const grid = usePaneGrid();
  const put = useMemo((): Put => {
    const paneGroup = pane && grid && groupOf(grid.drawnTree, pane)?.paneGroup;
    return (direction) => paneGroup && grid?.placeNext({ paneGroup, edge: direction === "below" ? "bottom" : "right" });
  }, [grid, pane]);
  useEffect(() => {
    if (!focused || pane === undefined) return;
    inUse = put;
    return () => {
      if (inUse === put) inUse = undefined;
    };
  }, [focused, pane, put]);
  return put;
}
