// Which bead waits for which, and where each stands on the map: what to do first is on the left.
import { graphlib, layout } from "@dagrejs/dagre";
import type { Bead } from "../contract.ts";

/** As in the stylesheet. Told, the map need not measure and draw all again at each change. */
export const SIZE = { width: 212, height: 76 };

type Point = { readonly x: number; readonly y: number };

export type Line = { readonly from: string; readonly to: string };
/** `path` is that of an SVG. */
export type Route = Line & { readonly path: string };
export type Place = { readonly bead: Bead; readonly key: string; readonly x: number; readonly y: number };

const keyIn = (project: string, id: string) => `${project}\n${id}`;

/** Each line goes from a bead to one that waits for it. */
export function linesOf(beads: readonly Bead[]): Line[] {
  const open = new Set(beads.filter(({ group }) => group !== "done").map(({ project, id }) => keyIn(project, id)));
  return beads.flatMap(({ project, id, blockedBy }) =>
    blockedBy.map((blocker) => ({ from: keyIn(project, blocker), to: keyIn(project, id) })).filter(({ from, to }) => open.has(from) && open.has(to)),
  );
}

/** Without the lines that others already tell: when b waits for a, and c for b, c waits for a. */
export function neededLines(lines: readonly Line[]): Line[] {
  const next = new Map<string, string[]>();
  for (const { from, to } of lines) next.set(from, [...(next.get(from) ?? []), to]);
  const isToldBy = (from: string, to: string) => {
    const seen = new Set((next.get(from) ?? []).filter((it) => it !== to && it !== from));
    for (const at of seen)
      for (const it of next.get(at) ?? [])
        if (it === to) return true;
        else if (it !== from) seen.add(it);
    return false;
  };
  return lines.filter(({ from, to }) => !isToldBy(from, to));
}

/** Where the beads that a line leads to or from stand, and how each line runs, past the cards that are in between. */
export function mapOf(beads: readonly Bead[], lines: readonly Line[]): { places: Place[]; routes: Route[] } {
  const linked = new Set(lines.flatMap(({ from, to }) => [from, to]));
  const graph = new graphlib.Graph();
  graph.setGraph({ rankdir: "LR", nodesep: 24, ranksep: 56 });
  graph.setDefaultEdgeLabel(() => ({}));
  const shown = beads.map((bead) => ({ bead, key: keyIn(bead.project, bead.id) })).filter(({ key }) => linked.has(key));
  for (const { key } of shown) graph.setNode(key, { ...SIZE });
  for (const { from, to } of lines) graph.setEdge(from, to);
  layout(graph);
  // The layout tells the middle of each.
  const middles = new Map(shown.map(({ key }) => [key, graph.node(key) as Point]));
  const columns = [...new Set([...middles.values()].map(({ x }) => x))];
  const routes = lines.map(({ from, to }) => {
    const [start, end] = [middles.get(from), middles.get(to)] as [Point, Point];
    const between = (graph.edge(from, to).points as Point[]).flatMap(({ x, y }) => {
      const column = columns.find((it) => Math.abs(it - x) < SIZE.width / 2 && it !== start.x && it !== end.x);
      return column === undefined ? [] : [{ x: column, y }];
    });
    const stops = [start, ...between, end];
    // Level beside each card, and a curve from one column to the next.
    const path = stops.slice(1).map((stop, n) => {
      const before = stops[n] as Point;
      const [left, right] = [before.x + SIZE.width / 2, stop.x - SIZE.width / 2];
      const half = (left + right) / 2;
      const past = n + 2 < stops.length ? ` H ${stop.x + SIZE.width / 2}` : "";
      return `C ${half} ${before.y} ${half} ${stop.y} ${right} ${stop.y}${past}`;
    });
    return { from, to, path: `M ${start.x + SIZE.width / 2} ${start.y} ${path.join(" ")}` };
  });
  const places = shown.map(({ bead, key }) => {
    const { x, y } = middles.get(key) as Point;
    return { bead, key, x: x - SIZE.width / 2, y: y - SIZE.height / 2 };
  });
  return { places, routes };
}

/** A bead with all that has to be done before it, and all that waits for it, however far. */
export function chainOf(key: string, lines: readonly Line[]): ReadonlySet<string> {
  const chain = new Set([key]);
  for (const [near, far] of [
    ["to", "from"],
    ["from", "to"],
  ] as const) {
    const seen = new Set([key]);
    // A set gives what is added while it is read, too.
    for (const at of seen) for (const line of lines) if (line[near] === at) seen.add(line[far]);
    for (const it of seen) chain.add(it);
  }
  return chain;
}
