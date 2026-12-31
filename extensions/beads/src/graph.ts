import { graphlib, layout } from "@dagrejs/dagre";
import type { Bead } from "../contract.ts";

export const SIZE = { width: 192, height: 72 };
const GAP = 32;
const PROJECT_GAP = 64;
const NAME = 32;

type Point = { readonly x: number; readonly y: number };

export type Line = { readonly from: string; readonly to: string };
export type Route = Line & { readonly path: string };
export type Place<B extends Bead = Bead> = { readonly bead: B; readonly key: string; readonly x: number; readonly y: number };

const keyIn = (project: string, id: string) => `${project}\n${id}`;

export function linesOf(beads: readonly Bead[]): Line[] {
  const open = new Set(beads.filter(({ group }) => group !== "done").map(({ project, id }) => keyIn(project, id)));
  return beads.flatMap(({ project, id, blockedBy }) =>
    blockedBy.map((blocker) => ({ from: keyIn(project, blocker), to: keyIn(project, id) })).filter(({ from, to }) => open.has(from) && open.has(to)),
  );
}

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

export function piecesOf<B extends Bead>(beads: readonly B[], lines: readonly Line[]): B[][] {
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

export type Drawing<B extends Bead> = {
  readonly places: readonly Place<B>[];
  readonly routes: readonly Route[];
  readonly names: readonly { readonly project: string; readonly y: number }[];
  readonly width: number;
  readonly height: number;
};

export function mapOf<B extends Bead>(pieces: readonly (readonly B[])[], lines: readonly Line[], named = false): Drawing<B> {
  const places: Place<B>[] = [];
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

function drawingOf<B extends Bead>(piece: readonly B[], all: readonly Line[], top: number) {
  const graph = new graphlib.Graph();
  // The edges are reversed, from right to left. This puts every bead that waits for nothing in the first column.
  graph.setGraph({ rankdir: "RL", ranker: "longest-path", nodesep: 12, ranksep: 48 });
  graph.setDefaultEdgeLabel(() => ({}));
  const shown = piece.map((bead) => ({ bead, key: keyIn(bead.project, bead.id) }));
  for (const { key } of shown) graph.setNode(key, { ...SIZE });
  const lines = all.filter(({ from }) => graph.hasNode(from));
  for (const { from, to } of lines) graph.setEdge(to, from);
  layout(graph);
  // dagre returns the center of each card.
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

export function chainOf(key: string, lines: readonly Line[]): ReadonlySet<string> {
  const chain = new Set([key]);
  for (const [near, far] of [
    ["to", "from"],
    ["from", "to"],
  ] as const) {
    const seen = new Set([key]);
    for (const at of seen) for (const line of lines) if (line[near] === at) seen.add(line[far]);
    for (const it of seen) chain.add(it);
  }
  return chain;
}
