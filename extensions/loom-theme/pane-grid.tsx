// Lets plugins arrange Pi's panes with Pi's own edits. Pi gives those only to what wraps its pane layout, and only one plugin can.

import { namedContext, plugin } from "@earendil-works/pi-roam/v1/web";
import {
  applyPaneEdit,
  groupOf,
  groupsOf,
  neighbourOf,
  type PaneEdge,
  type PaneEdit,
  type PaneGroupId,
  type PaneId,
  type PaneLayoutProps,
  type PaneNode,
  panesOf,
  zoomedGroup,
} from "@earendil-works/pi-roam/v1/web/layout";
import { type ComponentType, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { allClosing, without } from "./pane-sizes.ts";

type Place = { readonly paneGroup: PaneGroupId; readonly edge: PaneEdge };

export type PaneGrid = {
  readonly drawnTree: PaneNode;
  readonly arrange: (edits: readonly PaneEdit[]) => void;
  readonly placeNext: (place: Place) => void;
};

const theme = plugin("yassimba.loom-theme");

const Grid = namedContext<PaneGrid | undefined>(theme.id("pane-grid"), undefined);
export const PaneGridProvider = Grid.Provider;
export const usePaneGrid = () => useContext(Grid);

export const ThemeProvidesPaneGrid = theme.component<object>("provides-pane-grid");

type Layout = ComponentType<PaneLayoutProps>;

export function withPaneGrid(BuiltIn: Layout): Layout {
  function Provided(props: PaneLayoutProps) {
    const { grid, onClose } = useArranged(props);
    return (
      <PaneGridProvider value={grid}>
        <BuiltIn {...props} onClose={onClose} tree={grid.drawnTree} />
      </PaneGridProvider>
    );
  }
  return function Panes(props) {
    const alreadyProvided = usePaneGrid()?.drawnTree === props.tree;
    return alreadyProvided ? <BuiltIn {...props} /> : <Provided {...props} />;
  };
}

type EditsForNewViews = (before: PaneNode, now: PaneNode, focused: PaneId | undefined) => readonly PaneEdit[];
const asPiDoes: EditsForNewViews = () => [];

export function useArranged(layout: PaneLayoutProps, editsForNewViews = asPiDoes): { readonly grid: PaneGrid; readonly onClose: PaneLayoutProps["onClose"] } {
  const { placedTree, arrange, placeNext } = usePlacedViews(layout, editsForNewViews);
  const { drawnTree, onClose } = useClosing(placedTree, layout.onClose);
  const grid = useMemo(() => ({ drawnTree, arrange, placeNext }), [drawnTree, arrange, placeNext]);
  return { grid, onClose };
}

type Placed = { readonly hostTree: PaneNode; readonly edits: readonly PaneEdit[]; readonly placedTree: PaneNode };

function usePlacedViews({ tree, focused, onChange }: PaneLayoutProps, editsForNewViews: EditsForNewViews) {
  const [next, placeNext] = useState<Place>();
  // Draw the fixed tree at once and send the edits to the host after. Otherwise new views would first flash in Pi's own place.
  // Setting state while rendering is React's way to follow a prop.
  const [placed, setPlaced] = useState<Placed>({ hostTree: tree, edits: [], placedTree: tree });
  if (placed.hostTree !== tree) {
    const pane = next && panesOf(tree).find((each) => groupOf(placed.hostTree, each) === undefined);
    const edits = next && pane ? editsToPlace(tree, pane, next) : editsForNewViews(placed.hostTree, tree, focused);
    if (pane) placeNext(undefined);
    setPlaced({ hostTree: tree, edits, placedTree: edits.reduce(applyPaneEdit, tree) });
  }
  const arrange = useCallback(
    (edits: readonly PaneEdit[]) => {
      for (const edit of edits) onChange(edit);
    },
    [onChange],
  );
  // In an effect, so the host already has the tree that these edits are for.
  useEffect(() => arrange(placed.edits), [placed, arrange]);
  return { placedTree: placed.placedTree, arrange, placeNext };
}

function editsToPlace(tree: PaneNode, pane: PaneId, { paneGroup, edge }: Place): readonly PaneEdit[] {
  const back = ({ right: "left", left: "right", bottom: "up", top: "down" } as const)[edge];
  const alreadyThere = groupOf(tree, pane)?.tabs.length === 1 && neighbourOf(tree, pane, back)?.paneGroup === paneGroup;
  return alreadyThere ? [] : [{ kind: "split", pane, paneGroup, edge }];
}

function useClosing(tree: PaneNode, closeNow: PaneLayoutProps["onClose"]) {
  const [closing, setClosing] = useState<readonly PaneId[]>([]);
  if (closing.length > 0 && !closing.some((pane) => groupOf(tree, pane))) setClosing([]);
  const latestClose = useRef(closeNow);
  useEffect(() => {
    latestClose.current = closeNow;
  });
  const onClose = (panes: readonly PaneId[]) => {
    const duration = leavesRoom(tree, panes) ? resizeDuration() : 0;
    if (closing.length > 0 || duration === 0) return closeNow(panes);
    setClosing(panes);
    setTimeout(() => latestClose.current(panes), duration);
  };
  const drawnTree = useMemo(() => (closing.length > 0 ? without(tree, closing) : tree), [tree, closing]);
  return { drawnTree, onClose };
}

const leavesRoom = (tree: PaneNode, panes: readonly PaneId[]) =>
  zoomedGroup(tree) === undefined && groupsOf(tree).some((group) => allClosing(group, panes)) && !allClosing(tree, panes);

function resizeDuration(): number {
  const pane = document.querySelector("[data-pane-layout][data-settled] [data-share]");
  return pane ? Number.parseFloat(getComputedStyle(pane).transitionDuration) * 1000 : 0;
}
