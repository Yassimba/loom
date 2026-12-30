// The beads as a map of what waits for what.
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import {
  BaseEdge,
  type Edge,
  type EdgeProps,
  Handle,
  MarkerType,
  type Node,
  type NodeProps,
  Position,
  ReactFlow,
  useReactFlow,
  useViewportStore,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { createContext, type FocusEvent, useCallback, useContext, useEffect, useMemo } from "react";
import type { ViewProps } from "./bead.tsx";
import styles from "./beads.module.css";
import type { Bead } from "./contract.ts";
import { messages } from "./messages.ts";
import { chainOf, linesOf, mapOf, neededLines, type Place, piecesOf, SIZE } from "./src/graph.ts";
import { takesChats, Workers } from "./workers.tsx";

type BeadEdge = Edge<{ path: string }, "route">;
type BeadNode = Node<{ bead: Bead; faint: boolean; opened: boolean }, "bead">;
type NameNode = Node<{ name: string }, "name">;
/** From this zoom on the words of a card can be read. */
const READABLE = 0.85;
/** Around a card in sight, for its ring and who works on it. The stylesheet moves the map by as much, so that it lines up with the page. */
const EDGE = 16;
const Open = createContext<(bead: Bead) => void>(() => {});

type Props = Pick<ViewProps, "beads" | "opened" | "onOpen"> & {
  readonly query: string;
  /** Whether the search finds it. What hangs together with it stays, faint: without that its lines lead nowhere. */
  readonly found: (bead: Bead) => boolean;
  /** Undefined when all are of one project. */
  readonly projectNameOf: (bead: Pick<Bead, "project">) => string | undefined;
};

export function Graph({ beads, opened, onOpen, query, found, projectNameOf }: Props) {
  const { t } = useMessages(messages);
  const { lines, pieces } = useMemo(() => {
    const lines = neededLines(linesOf(beads));
    return { lines, pieces: piecesOf(beads, lines) };
  }, [beads]);
  const shown = pieces.filter((piece) => piece.some(found));
  const { places, routes, names, width, height } = mapOf(
    shown,
    lines,
    shown.some(([bead]) => bead && projectNameOf(bead) !== undefined),
  );
  if (places.length === 0) return <p className={styles.quiet}>{t(query === "" ? "noLines" : "noMatch")}</p>;
  const chain = places.some(({ key }) => key === opened) ? chainOf(opened ?? "", lines) : undefined;
  const isFaint = new Map(places.map(({ bead, key }) => [key, !found(bead) || chain?.has(key) === false]));
  const nodes = [
    ...names.map(
      ({ project, y }): NameNode => ({
        id: `name ${project}`,
        type: "name",
        position: { x: 0, y },
        data: { name: projectNameOf({ project }) ?? "" },
      }),
    ),
    ...places.map(
      ({ bead, key, x, y }): BeadNode => ({
        id: key,
        type: "bead",
        position: { x, y },
        measured: SIZE,
        data: { bead, faint: isFaint.get(key) === true, opened: key === opened },
      }),
    ),
  ];
  const edges = routes.map(({ from, to, path }): BeadEdge => {
    const faint = isFaint.get(from) || isFaint.get(to);
    return {
      id: `${from}\n${to}`,
      type: "route",
      source: from,
      target: to,
      data: { path },
      markerEnd: { type: MarkerType.ArrowClosed, color: "var(--xy-edge-stroke)" },
      className: (faint ? styles.faint : undefined) ?? "",
    };
  });
  return (
    <Open value={onOpen}>
      <div className={styles.graph} data-beads-graph="">
        <ReactFlow
          edges={edges}
          edgesFocusable={false}
          edgeTypes={EDGE_TYPES}
          elementsSelectable={false}
          maxZoom={1.5}
          minZoom={0.3}
          nodes={nodes}
          nodesConnectable={false}
          nodesDraggable={false}
          nodesFocusable={false}
          nodeTypes={NODE_TYPES}
          panOnScroll
          proOptions={{ hideAttribution: true }}
        >
          <View height={height} place={places.find(({ key }) => key === opened)} query={query} width={width} />
        </ReactFlow>
      </div>
    </Open>
  );
}

type ViewSize = { readonly width: number; readonly height: number };

/** Moves the map no further than it takes to have all of a card in sight. */
function useShow() {
  const { getViewport, setViewport } = useReactFlow();
  return useCallback(
    (card: Pick<Place, "x" | "y">, view: ViewSize) => {
      const { x, y, zoom } = getViewport();
      const into = (start: number, size: number, room: number) => Math.max(EDGE - start, Math.min(0, room - EDGE - start - size));
      const right = into(card.x * zoom + x, SIZE.width * zoom, view.width);
      const down = into(card.y * zoom + y, SIZE.height * zoom, view.height);
      if (right !== 0 || down !== 0)
        void setViewport({ x: x + right, y: y + down, zoom }, { duration: matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 200 });
    },
    [getViewport, setViewport],
  );
}

const useView = (): ViewSize => {
  const width = useViewportStore(({ width }) => width);
  const height = useViewportStore(({ height }) => height);
  return useMemo(() => ({ width, height }), [width, height]);
};

type ViewProp = ViewSize & { readonly query: string; readonly place: Pick<Place, "x" | "y"> | undefined };

/** Begins at the top left, as wide as fits, and keeps the bead that opens in sight beside its panel; draws nothing. */
function View({ width, query, place }: ViewProp) {
  const { setViewport } = useReactFlow();
  const view = useView();
  const show = useShow();
  const measured = view.width > 0;
  // biome-ignore lint/correctness/useExhaustiveDependencies: only for another search. A bead that changes, or a panel that opens, must not move the map.
  useEffect(() => {
    if (measured) void setViewport({ x: EDGE, y: EDGE, zoom: Math.max(READABLE, Math.min(1, (view.width - 2 * EDGE) / width)) });
  }, [measured, query]);
  const { x, y } = place ?? {};
  useEffect(() => {
    if (measured && x !== undefined && y !== undefined) show({ x, y }, view);
  }, [measured, x, y, view, show]);
  return null;
}

const EDGE_TYPES = {
  route: ({ data, markerEnd }: EdgeProps<BeadEdge>) => <BaseEdge markerEnd={markerEnd} path={data?.path ?? ""} />,
};
const NODE_TYPES = {
  bead: NodeView,
  name: ({ data: { name } }: NodeProps<NameNode>) => <h2 className={styles.heading}>{name}</h2>,
};

function NodeView({ data: { bead, faint, opened }, positionAbsoluteX: x, positionAbsoluteY: y }: NodeProps<BeadNode>) {
  const { t } = useMessages(messages);
  const open = useContext(Open);
  const show = useShow();
  const view = useView();
  // One that Tab reaches may be out of sight, and the map does not scroll to it.
  const onFocus = (event: FocusEvent<HTMLElement>) => event.currentTarget.matches(":focus-visible") && show({ x, y }, view);
  const words = `${bead.title} (${t(bead.group)})`;
  // "nopan": else the smallest move of a press drags the map, and the bead does not open.
  return (
    <div {...takesChats(bead)} className={styles.nodeBox} data-faint={faint ? "" : undefined}>
      <Handle position={Position.Left} type="target" />
      <button
        aria-label={words}
        aria-pressed={opened}
        className={`nopan ${styles.node}`}
        data-bead={bead.id}
        data-group={bead.group}
        onClick={() => open(bead)}
        onFocus={onFocus}
        title={words}
        type="button"
      >
        <span className={styles.nodeTitle}>{bead.title}</span>
        {/* What waits has a line that says so, and what is worked on has who does. */}
        {bead.group === "ready" || bead.group === "you" ? <span aria-hidden="true" className={styles.dot} /> : null}
      </button>
      <Workers bead={bead} names="none" />
      <Handle position={Position.Right} type="source" />
    </div>
  );
}
