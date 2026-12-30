// Which bead waits for which, and where each stands on the map: what to do first is on the left.
import { graphlib, layout } from "@dagrejs/dagre";
import type { Bead } from "../contract.ts";

/** As in the stylesheet. Told, the map need not measure and draw all again at each change. */
export const SIZE = { width: 192, height: 56 };
/** Between two chains, more of it between two projects, and room for the name of one. */
const GAP = 32;
const PROJECT_GAP = 64;
const NAME = 32;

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

/** The beads that hang together, each a drawing of its own. One without lines is in none. */
export function piecesOf(beads: readonly Bead[], lines: readonly Line[]): Bead[][] {
  const near = new Map<string, string[]>();
  for (const { from, to } of lines) {
    near.set(from, [...(near.get(from) ?? []), to]);
    near.set(to, [...(near.get(to) ?? []), from]);
  }
  const placed = new Set<string>();
  return beads.flatMap((bead) => {
    const key = keyIn(bead.project, bead.id);
    if (!near.has(key) || placed.has(key)) return [];
    const piece = new Set([key]);
    for (const at of piece) for (const it of near.get(at) ?? []) piece.add(it);
    for (const it of piece) placed.add(it);
    return [beads.filter(({ project, id }) => piece.has(keyIn(project, id)))];
  });
}

export type Drawing = {
  readonly places: readonly Place[];
  readonly routes: readonly Route[];
  /** Where each project begins. */
  readonly names: readonly { readonly project: string; readonly y: number }[];
  readonly width: number;
  readonly height: number;
};

/** The pieces below each other, those of a project together. `named` leaves room for the names of the projects. */
export function mapOf(pieces: readonly (readonly Bead[])[], lines: readonly Line[], named = false): Drawing {
  const places: Place[] = [];
  const routes: Route[] = [];
  const names: { project: string; y: number }[] = [];
  let width = 0;
  let y = 0;
  for (const project of new Set(pieces.map(([bead]) => bead?.project ?? ""))) {
    if (named) {
      if (y > 0) y += PROJECT_GAP - GAP;
      names.push({ project, y });
      y += NAME;
    }
    for (const piece of pieces.filter(([bead]) => bead?.project === project)) {
      const drawn = drawingOf(piece, lines, y);
      places.push(...drawn.places);
      routes.push(...drawn.routes);
      width = Math.max(width, drawn.width);
      y += drawn.height + GAP;
    }
  }
  return { places, routes, names, width, height: Math.max(0, y - GAP) };
}

/** One piece, from `top` down. A line runs past the cards that are between its ends. */
function drawingOf(piece: readonly Bead[], all: readonly Line[], top: number) {
  const graph = new graphlib.Graph();
  // Told from the end to the start: that puts all that waits for nothing in the first column, not next to what waits for it.
  graph.setGraph({ rankdir: "RL", ranker: "longest-path", nodesep: 12, ranksep: 48 });
  graph.setDefaultEdgeLabel(() => ({}));
  const shown = piece.map((bead) => ({ bead, key: keyIn(bead.project, bead.id) }));
  for (const { key } of shown) graph.setNode(key, { ...SIZE });
  const lines = all.filter(({ from }) => graph.hasNode(from));
  for (const { from, to } of lines) graph.setEdge(to, from);
  layout(graph);
  // The layout tells the middle of each.
  const middles = new Map(
    shown.map(({ key }) => {
      const { x, y } = graph.node(key) as Point;
      return [key, { x, y: y + top }];
    }),
  );
  const columns = [...new Set([...middles.values()].map(({ x }) => x))];
  const routes = lines.map(({ from, to }) => {
    const [start, end] = [middles.get(from), middles.get(to)] as [Point, Point];
    const between = [...(graph.edge(to, from).points as Point[])].reverse().flatMap(({ x, y }) => {
      const column = columns.find((it) => Math.abs(it - x) < SIZE.width / 2 && it !== start.x && it !== end.x);
      return column === undefined ? [] : [{ x: column, y: y + top }];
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
  const { width = 0, height = 0 } = graph.graph();
  return { places, routes, width, height };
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
