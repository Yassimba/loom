import type { Edge, Node } from "@xyflow/react";
import type { Status } from "../asking.ts";

export type Card = { readonly name: string; readonly status: Status; readonly words?: string | undefined; readonly href?: string };
export type Session = Card & { readonly id: string; readonly project: string; readonly subagents: readonly (Card & { readonly id: string })[] };
export type CardNode = Node<Card, "card">;

const COLUMN = 300;
const ROW = 72;
/** As in the stylesheet. Told, React Flow need not measure and draw all again at each change. */
export const SIZE = { width: 220, height: 56 };

/** Projects, their sessions and those sessions' subagents, from left to right; each is halfway down what it leads to. */
export function graphOf(sessions: readonly Session[], projects: ReadonlyMap<string, string>): { nodes: CardNode[]; edges: Edge[] } {
  const nodes: CardNode[] = [];
  const edges: Edge[] = [];
  let bottom = 0;
  const add = (id: string, column: number, data: Card, parent?: string, children?: () => void) => {
    const top = bottom;
    children?.();
    if (bottom === top) bottom += ROW;
    nodes.push({ id, type: "card", data, measured: SIZE, position: { x: column * COLUMN, y: (top + bottom - ROW) / 2 } });
    if (parent) edges.push({ id, source: parent, target: id });
  };
  for (const project of new Set(sessions.map((session) => session.project)))
    add(project, 0, { name: projects.get(project) ?? "…", status: "quiet" }, undefined, () => {
      for (const { id, subagents, ...card } of sessions.filter((session) => session.project === project))
        add(id, 1, card, project, () => {
          for (const { id: subagent, ...card } of subagents) add(`${id}/${subagent}`, 2, card, id);
        });
    });
  return { nodes, edges };
}
