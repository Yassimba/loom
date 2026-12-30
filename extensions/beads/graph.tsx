// The beads as a map of what waits for what.
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import {
  Background,
  BaseEdge,
  Controls,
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
import { createContext, type FocusEvent, useContext, useEffect, useMemo } from "react";
import type { ViewProps } from "./bead.tsx";
import styles from "./beads.module.css";
import type { Bead } from "./contract.ts";
import { messages } from "./messages.ts";
import { chainOf, linesOf, mapOf, neededLines, type Place, SIZE } from "./src/graph.ts";

type BeadEdge = Edge<{ path: string }, "route">;
type BeadNode = Node<{ bead: Bead; faint: boolean; opened: boolean }, "bead">;
/** From this zoom on the words of a card can be read. */
const READABLE = 0.85;
const Open = createContext<(bead: Bead) => void>(() => {});

type Props = Pick<ViewProps, "beads" | "opened" | "onOpen"> & {
  /** Whether the search finds it. The others stay, faint: without them the lines lead nowhere. */
  readonly found: (bead: Bead) => boolean;
};

export function Graph({ beads, opened, onOpen, found }: Props) {
  const { t } = useMessages(messages);
  const { lines, places, routes } = useMemo(() => {
    const lines = neededLines(linesOf(beads));
    return { lines, ...mapOf(beads, lines) };
  }, [beads]);
  const chain = opened !== undefined && places.some(({ key }) => key === opened) ? chainOf(opened, lines) : undefined;
  const nodes = places.map(
    ({ bead, key, x, y }): BeadNode => ({
      id: key,
      type: "bead",
      position: { x, y },
      measured: SIZE,
      data: { bead, faint: !found(bead) || chain?.has(key) === false, opened: key === opened },
    }),
  );
  const edges = routes.map(({ from, to, path }): BeadEdge => {
    const faint = chain && !(chain.has(from) && chain.has(to));
    return {
      id: `${from}\n${to}`,
      type: "route",
      source: from,
      target: to,
      data: { path },
      markerEnd: { type: MarkerType.ArrowClosed },
      className: (faint ? styles.faint : undefined) ?? "",
    };
  });
  const alone = beads.filter(({ group }) => group !== "done").length - places.length;
  return (
    <Open value={onOpen}>
      <div className={styles.graph} data-beads-graph="">
        {places.length === 0 ? (
          <p className={styles.quiet}>{t("noLines")}</p>
        ) : (
          <ReactFlow
            edges={edges}
            edgesFocusable={false}
            elementsSelectable={false}
            fitView
            fitViewOptions={{ maxZoom: 1, padding: 0.08 }}
            minZoom={0.2}
            edgeTypes={EDGE_TYPES}
            nodes={nodes}
            nodesConnectable={false}
            nodesDraggable={false}
            nodesFocusable={false}
            nodeTypes={NODE_TYPES}
            panOnScroll
          >
            <Background />
            <Controls showInteractive={false} />
            <Middle place={places.find(({ key }) => key === opened)} />
          </ReactFlow>
        )}
      </div>
      {places.length > 0 && alone > 0 ? <p className={styles.quiet}>{t("alone", alone)}</p> : null}
    </Open>
  );
}

/** Brings the bead that opens to the middle of the room that its panel leaves; draws nothing. */
function Middle({ place }: { readonly place: Pick<Place, "x" | "y"> | undefined }) {
  const { getZoom, setCenter } = useReactFlow();
  const width = useViewportStore(({ width }) => width);
  const { x, y } = place ?? {};
  useEffect(() => {
    if (x !== undefined && y !== undefined && width > 0)
      void setCenter(x + SIZE.width / 2, y + SIZE.height / 2, { zoom: Math.max(getZoom(), READABLE), duration: 200 });
  }, [x, y, width, getZoom, setCenter]);
  return null;
}

const EDGE_TYPES = {
  route: ({ data, markerEnd }: EdgeProps<BeadEdge>) => <BaseEdge markerEnd={markerEnd} path={data?.path ?? ""} />,
};
const NODE_TYPES = { bead: NodeView };

function NodeView({ data: { bead, faint, opened }, positionAbsoluteX: x, positionAbsoluteY: y }: NodeProps<BeadNode>) {
  const { t } = useMessages(messages);
  const open = useContext(Open);
  const { getZoom, setCenter } = useReactFlow();
  // One that Tab reaches may be out of sight, and the map does not scroll to it.
  const show = (event: FocusEvent<HTMLElement>) =>
    event.currentTarget.matches(":focus-visible") && void setCenter(x + SIZE.width / 2, y + SIZE.height / 2, { zoom: getZoom() });
  // "nopan": else the smallest move of a press drags the map, and the bead does not open.
  return (
    <button
      aria-pressed={opened}
      className={`nopan ${styles.node}`}
      data-bead={bead.id}
      data-faint={faint ? "" : undefined}
      data-group={bead.group}
      onClick={() => open(bead)}
      onFocus={show}
      title={bead.title}
      type="button"
    >
      <Handle position={Position.Left} type="target" />
      <span className={styles.nodeTitle}>{bead.title}</span>
      <span className={styles.nodeState}>
        <span aria-hidden="true" className={styles.dot} />
        {t(bead.group)}
        {bead.priority < 2 ? <span data-priority={bead.priority}>P{bead.priority}</span> : null}
      </span>
      <Handle position={Position.Right} type="source" />
    </button>
  );
}
