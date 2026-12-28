/**
 * Entry points for the layered diagrams (flowchart, state, class, ER):
 * choose what each node box holds, lay the graph out, paint it, orient it.
 * Subgraphs recurse: each becomes a framed box holding its own canvas.
 */

import { Canvas } from './canvas.ts'
import type { Anchor, Edge, Node } from './graph.ts'
import { Graph } from './graph.ts'
import { type Limits, wrapLabel } from './labels.ts'
import { type Layout, layout, type NodeExtra } from './layout.ts'
import { frameOrigin, orient, paint } from './paint.ts'

/** A laid-out canvas, or `null` when the diagram is empty or over the cell cap. */
export type CanvasResult = Canvas | null

/** Flowchart and state diagrams: plain boxes, no extra content. */
export function layoutFlowchart(graph: Graph, limits: Limits): CanvasResult {
  const extras: NodeExtra[] = graph.nodes.map(() => ({ kind: 'plain' }))
  const canvas = layoutCanvas(graph, extras, limits)
  return canvas && orient(canvas, graph)
}

/**
 * Class and ER diagrams: boxes divided into title / attribute / method
 * rows. A member longer than twice the label wrap (a signature with many
 * parameters) wraps at word boundaries, so one wide member stops
 * widening its whole rank's column.
 */
export function layoutClass(graph: Graph, limits: Limits): CanvasResult {
  const extras: NodeExtra[] = graph.nodes.map((node) => ({
    kind: 'compartments',
    sections: (node.sections ?? [[node.label]]).map((rows) =>
      rows.flatMap((row) => wrapLabel(row, 2 * limits.wrap, 3)),
    ),
  }))
  const canvas = layoutCanvas(graph, extras, limits)
  return canvas && orient(canvas, graph)
}

// -------------------------------------------------------------------- groups

/**
 * The overview of a grouped diagram: every top-level subgraph becomes one
 * node labelled with its title and member count in parentheses, edges between two
 * subgraphs (or a subgraph and a loose node) merge into one, and edges
 * inside a subgraph disappear. Multilevel drawing's coarsest level
 * (Walshaw), used when the full diagram is too wide for the space.
 */
function collapseGroups(graph: Graph): Graph {
  const out = new Graph(graph.dir)
  out.classDefs = graph.classDefs
  const topOf = (g: number | null): number | null => {
    let cur = g
    while (cur !== null && graph.groups[cur].parent !== null) cur = graph.groups[cur].parent
    return cur
  }
  const groupNode = new Map<number, number>()
  const members = new Map<number, number>()
  graph.nodeGroup.forEach((g) => {
    const t = topOf(g)
    if (t !== null) members.set(t, (members.get(t) ?? 0) + 1)
  })
  const nodeAt = new Map<number, number>()
  graph.nodes.forEach((node, v) => {
    const t = topOf(graph.nodeGroup[v])
    if (t === null) {
      if (graph.groups.some((g) => graph.index.get(g.id) === v)) return
      nodeAt.set(v, out.nodes.length)
      out.nodes.push(node)
      out.nodeGroup.push(null)
      return
    }
    let gn = groupNode.get(t)
    if (gn === undefined) {
      gn = out.nodes.length
      const count = members.get(t) ?? 0
      out.nodes.push({ label: `${graph.groups[t].label || graph.groups[t].id} (${count})`, shape: 'rect' })
      out.nodeGroup.push(null)
      groupNode.set(t, gn)
    }
    nodeAt.set(v, gn)
  })
  // A node whose id names a subgraph stands for it.
  graph.groups.forEach((g, gi) => {
    const v = graph.index.get(g.id)
    const t = topOf(gi)
    if (v !== undefined && t !== null && groupNode.has(t)) nodeAt.set(v, groupNode.get(t) as number)
  })
  const seen = new Set<string>()
  for (const e of graph.edges) {
    const a = nodeAt.get(e.from)
    const b = nodeAt.get(e.to)
    if (a === undefined || b === undefined || a === b) continue
    const key = `${a}>${b}`
    if (seen.has(key)) continue
    seen.add(key)
    out.edges.push({ ...e, from: a, to: b, label: null, cardFrom: undefined, cardTo: undefined })
  }
  return out
}

/** An endpoint inside a scope: a plain node or a (proxied) subgraph. */
interface ScopeItem {
  group: boolean
  i: number
}

/**
 * Lay out a flowchart that uses `subgraph`.
 *
 * Each subgraph becomes a framed box holding its own independently laid-out
 * canvas. An edge is drawn in the innermost scope containing both endpoints;
 * one crossing a subgraph boundary attaches to the frame instead of the node.
 */
export function layoutGrouped(graph: Graph, limits: Limits): CanvasResult {
  if (limits.collapse) return layoutFlowchart(collapseGroups(graph), limits)
  // A node whose id matches a subgraph id stands in for that subgraph.
  const proxy = new Map<number, number>()
  graph.groups.forEach((g, gi) => {
    const ni = graph.index.get(g.id)
    if (ni !== undefined) proxy.set(ni, gi)
  })

  const groupChain = (g: number | null): number[] => {
    const chain: number[] = []
    let cur = g
    while (cur !== null) {
      chain.push(cur)
      cur = graph.groups[cur].parent
    }
    return chain.reverse()
  }
  const endpoint = (n: number): { item: ScopeItem; chain: number[] } => {
    const gi = proxy.get(n)
    return gi === undefined
      ? { item: { group: false, i: n }, chain: groupChain(graph.nodeGroup[n]) }
      : { item: { group: true, i: gi }, chain: groupChain(graph.groups[gi].parent) }
  }

  /** Edges bucketed by the scope that draws them; `null` is the top level. */
  const scopeEdges = new Map<number | null, [ScopeItem, ScopeItem, number][]>()
  const referenced = new Array<boolean>(graph.groups.length).fill(false)
  graph.edges.forEach((e, ei) => {
    const f = endpoint(e.from)
    const t = endpoint(e.to)
    let k = 0
    while (k < f.chain.length && k < t.chain.length && f.chain[k] === t.chain[k]) k++
    const scope = k === 0 ? null : f.chain[k - 1]
    const fItem = f.chain.length > k ? { group: true, i: f.chain[k] } : f.item
    const tItem = t.chain.length > k ? { group: true, i: t.chain[k] } : t.item
    for (const item of [fItem, tItem]) {
      if (item.group) referenced[item.i] = true
    }
    const list = scopeEdges.get(scope)
    if (list) list.push([fItem, tItem, ei])
    else scopeEdges.set(scope, [[fItem, tItem, ei]])
  })

  const directNodes = new Map<number | null, number[]>()
  graph.nodeGroup.forEach((g, ni) => {
    if (proxy.has(ni)) return
    const list = directNodes.get(g)
    if (list) list.push(ni)
    else directNodes.set(g, [ni])
  })

  // Drop empty subgraphs, but keep any that an edge attaches to. Walked by
  // the actual child relation: state `--` regions reparent earlier groups
  // under later ones, so index order says nothing about depth.
  const childGroups: number[][] = graph.groups.map(() => [])
  graph.groups.forEach((g, gi) => {
    if (g.parent !== null) childGroups[g.parent].push(gi)
  })
  const keep = new Array<boolean>(graph.groups.length).fill(false)
  const visit = (gi: number): boolean => {
    let kept = referenced[gi] || (directNodes.get(gi) ?? []).length > 0
    for (const c of childGroups[gi]) if (visit(c)) kept = true
    keep[gi] = kept
    return kept
  }
  graph.groups.forEach((g, gi) => {
    if (g.parent === null) visit(gi)
  })

  const scope = buildScope(graph, null, scopeEdges, directNodes, keep, limits)
  return scope && orient(scope.canvas, graph)
}

/** A laid-out scope: its canvas and where every node inside it (at any depth) landed. */
interface Scope {
  canvas: Canvas
  anchors: Map<number, Anchor>
}

function buildScope(
  graph: Graph,
  scope: number | null,
  scopeEdges: Map<number | null, [ScopeItem, ScopeItem, number][]>,
  directNodes: Map<number | null, number[]>,
  keep: boolean[],
  limits: Limits,
  /** Rows (frame-local, left-to-right) nodes in earlier sibling frames landed on. */
  wants: Map<number, number> = new Map(),
): Scope | null {
  const items: ScopeItem[] = (directNodes.get(scope) ?? []).map((i) => ({ group: false, i }))
  const childGroups = graph.groups
    .map((_, gi) => gi)
    .filter((gi) => graph.groups[gi].parent === scope && keep[gi])
  items.push(...childGroups.map((i) => ({ group: true, i })))
  // In declaration order, a frame standing where its first member was
  // named: ranking breaks cycles from the first item, the author's entry.
  const firstIn = (gi: number): number => {
    let first = graph.nodes.length
    graph.nodeGroup.forEach((g, ni) => {
      for (let at: number | null = g; at !== null; at = graph.groups[at].parent) {
        if (at === gi) first = Math.min(first, ni)
      }
    })
    return first
  }
  // A member whose edges reach nodes declared before this scope follows
  // those peers' order (their mean index) instead of its own: the frame
  // laid out on its own would otherwise keep declaration order and cross
  // every edge the peers fan into it. Peers declared later are not yet
  // ordered, so the first scope named stays the reference.
  // Only a member with no edge inside the scope follows its peers: the
  // inner layout already orders and aligns the others by their own edges.
  const outside = (ni: number): boolean => {
    for (let g = graph.nodeGroup[ni]; g !== null; g = graph.groups[g].parent) if (g === scope) return false
    return true
  }
  const peersOf = (ni: number): number[] => graph.edges.flatMap((e) => (e.from === ni ? [e.to] : e.to === ni ? [e.from] : []))
  const loose = (ni: number): boolean => peersOf(ni).every(outside)
  const first = Math.min(...items.filter((it) => !it.group).map((it) => it.i))
  const byPeers = (ni: number): number => {
    const peers = loose(ni) ? peersOf(ni).filter((p) => p < first) : []
    return peers.length === 0 ? ni : peers.reduce((s, p) => s + p, 0) / peers.length
  }
  const order = (item: ScopeItem): number => (item.group ? firstIn(item.i) : byPeers(item.i))
  items.sort((a, b) => order(a) - order(b))

  if (items.length === 0) return { canvas: new Canvas(1, 1), anchors: new Map() }

  const nodeAt = new Map<number, number>()
  const groupAt = new Map<number, number>()
  const nodes: Node[] = []
  const extras: NodeExtra[] = []
  const subScopes = new Map<number, Scope>()
  // A member's peers in sibling frames, once laid out, say which row it
  // should sit on; the mean of their rows is the want.
  // Rows only match when every loose member faces the same sibling frame;
  // peers spread over several frames sit on rows of different frames.
  const framed = (p: number): boolean => graph.nodeGroup[p] !== null
  const facing = new Set(items.filter((it) => !it.group && loose(it.i)).flatMap((it) => peersOf(it.i).filter(framed).map((p) => graph.nodeGroup[p])))
  // Only a pair that have each other alone can share a row: a fan's
  // mean row would move on every pass and the frames chase each other down.
  const peerRow = (ni: number): number | undefined => {
    if (!loose(ni) || facing.size !== 1) return undefined
    const peers = peersOf(ni).filter(framed)
    const p = peers[0]
    if (peers.length !== 1 || peersOf(p).filter(framed).length !== 1) return undefined
    return wants.get(p)
  }
  for (const item of items) {
    ;(item.group ? groupAt : nodeAt).set(item.i, nodes.length)
    if (!item.group) {
      nodes.push({
        label: graph.nodes[item.i].label,
        shape: graph.nodes[item.i].shape,
        classes: graph.nodes[item.i].classes,
        href: graph.nodes[item.i].href,
      })
      extras.push({ kind: 'plain' })
    } else {
      nodes.push({ label: graph.groups[item.i].label, shape: 'rect' })
      extras.push({ kind: 'frame', sub: new Canvas(1, 1) })
    }
  }
  // Frames are built until their rows settle: the first pass lays each
  // out on its own, later ones move boxes down to the rows their peers
  // took, and a box only ever moves down, so three passes suffice.
  for (let pass = 0; pass < 3; pass++) {
    const before = new Map(wants)
    for (const item of items) {
      if (!item.group) continue
      const sub = buildScope(graph, item.i, scopeEdges, directNodes, keep, limits, wants)
      if (sub === null) return null
      const li = groupAt.get(item.i) as number
      subScopes.set(li, sub)
      extras[li] = { kind: 'frame', sub: sub.canvas }
    }
    if ([...wants].every(([k, v]) => before.get(k) === v)) break
  }
  items.forEach((item) => {
    if (!item.group) extras[nodeAt.get(item.i) as number] = { kind: 'plain', row: peerRow(item.i) }
  })

  // An end standing for a frame remembers the inner node it really joins.
  const anchorOf = (item: ScopeItem, node: number): Anchor | undefined =>
    item.group ? subScopes.get(groupAt.get(item.i) as number)?.anchors.get(node) : undefined
  const edges: Edge[] = []
  for (const [f, t, ei] of scopeEdges.get(scope) ?? []) {
    const fi = (f.group ? groupAt : nodeAt).get(f.i)
    const ti = (t.group ? groupAt : nodeAt).get(t.i)
    if (fi === undefined || ti === undefined) continue
    const e = graph.edges[ei]
    const collapsed: Edge = {
      from: fi,
      to: ti,
      label: e.label,
      headTo: e.headTo,
      headFrom: e.headFrom,
      line: e.line,
      fromAnchor: anchorOf(f, e.from),
      toAnchor: anchorOf(t, e.to),
    }
    // Repeats of one inner-node pair ride the same cells; draw them once.
    // Top-down layout ports arrivals only (every edge leaves a frame at
    // its centre), so there the box an edge leaves makes no difference.
    const ported = graph.dir === 'right' || graph.dir === 'left'
    const twin = (a: Edge, b: Edge): boolean =>
      a.from === b.from &&
      a.to === b.to &&
      (!ported || a.fromAnchor?.node === b.fromAnchor?.node) &&
      a.toAnchor?.node === b.toAnchor?.node &&
      a.label === b.label &&
      a.headTo === b.headTo &&
      a.headFrom === b.headFrom &&
      a.line === b.line
    if ((f.group || t.group) && edges.some((x) => twin(x, collapsed))) continue
    edges.push(collapsed)
  }

  // Layout only reads nodes/edges/dir, so a bare Graph carrying those is enough.
  const synth = new Graph(graph.dir)
  synth.nodes = nodes
  synth.edges = edges
  const drawn = drawBest(synth, extras, limits)
  if (drawn === null) return null
  const { lay, canvas } = drawn

  const anchors = new Map<number, Anchor>()
  for (const item of items) {
    const li = (item.group ? groupAt : nodeAt).get(item.i) as number
    const p = lay.placed[li]
    if (!item.group) {
      anchors.set(item.i, { node: item.i, x: p.x, y: p.y, w: p.w, h: p.h })
      wants.set(item.i, p.cy)
      continue
    }
    const sub = subScopes.get(li) as Scope
    const [ox, oy] = frameOrigin(p, sub.canvas)
    for (const a of sub.anchors.values()) anchors.set(a.node, { ...a, x: a.x + ox, y: a.y + oy })
  }
  return { canvas, anchors }
}

/** Lay out and paint one scope. */
function layoutCanvas(graph: Graph, extras: NodeExtra[], limits: Limits): CanvasResult {
  return drawBest(graph, extras, limits)?.canvas ?? null
}

/** Other starting orders tried when the author's order draws a crossing. */
const VARIANTS = 8
/** Free sources tried on the far side, two layouts each. */
const MAX_TURNS = 8

/** Boxes a route runs through on its way between two others. */
function pierced(graph: Graph, lay: Layout): number {
  let count = 0
  graph.edges.forEach((e, i) => {
    const points = lay.routes[i]?.points ?? []
    lay.placed.forEach((box, j) => {
      if (j === e.from || j === e.to) return
      const hit = points.some(([x, y], k) => {
        if (k === 0) return false
        const [px, py] = points[k - 1]
        return (
          Math.max(x, px) >= box.x && Math.min(x, px) < box.x + box.w && Math.max(y, py) >= box.y && Math.min(y, py) < box.y + box.h
        )
      })
      if (hit) count++
    })
  })
  return count
}

/** Corners the routes turn. */
function bends(lay: Layout): number {
  let count = 0
  for (const route of lay.routes) {
    const points = route?.points ?? []
    for (let k = 2; k < points.length; k++) {
      if ((points[k][0] === points[k - 1][0]) !== (points[k - 1][0] === points[k - 2][0])) count++
    }
  }
  return count
}

/**
 * Places where one edge's line runs straight across another's. Counted
 * from the routes, not the glyphs: where a line crosses a trunk that a
 * third edge joins, the canvas shows one `┼` and cannot tell the crossing
 * from the join. Edges that ride one trunk run along each other and cross
 * nothing.
 */
function crossed(lay: Layout): number {
  type Run = [number, number, number]
  const runs = lay.routes.map((route) => {
    const across: Run[] = []
    const along: Run[] = []
    const points = route?.points ?? []
    for (let k = 1; k < points.length; k++) {
      const [[px, py], [x, y]] = [points[k - 1], points[k]]
      if (py === y) across.push([y, Math.min(px, x), Math.max(px, x)])
      else along.push([x, Math.min(py, y), Math.max(py, y)])
    }
    return { across, along }
  })
  const cells = new Set<string>()
  runs.forEach((a, i) => {
    runs.forEach((b, k) => {
      if (i === k) return
      for (const [y, x0, x1] of a.across) for (const [x, y0, y1] of b.along) if (x0 < x && x < x1 && y0 < y && y < y1) cells.add(`${x},${y}`)
    })
  })
  return cells.size
}

/**
 * Pairs of edges between the same two ranks whose ends are in opposite
 * order, where at least one carries a label. Such a pair must cross, or
 * else merge into lines that hide the crossing; merged, the reader cannot
 * tell which line a label names. Unlabelled pairs are left out: they either
 * share a trunk honestly or show a crossing the canvas already counts.
 */
function tangled(graph: Graph, lay: Layout): number {
  const axis = graph.dir === 'down' || graph.dir === 'up' ? 0 : 1
  const ends = graph.edges.map((e, i) => {
    const points = lay.routes[i]?.points ?? []
    if (points.length < 2) return null
    return { band: `${lay.placed[e.from].rank}>${lay.placed[e.to].rank}`, from: points[0][axis], to: points[points.length - 1][axis], named: e.label !== null }
  })
  let count = 0
  for (let i = 0; i < ends.length; i++) {
    for (let k = i + 1; k < ends.length; k++) {
      const [a, b] = [ends[i], ends[k]]
      if (a === null || b === null || a.band !== b.band || !(a.named || b.named)) continue
      if ((a.from - b.from) * (a.to - b.to) < 0) count++
    }
  }
  return count
}

/**
 * Sources that may sit on either side of what they point at. Flow runs
 * from step to step, and a box nothing leaves has no onward flow: the far
 * side of it is free, and a source that feeds only such boxes can stand
 * there with its arrows still pointing at them.
 */
function freeSources(graph: Graph): number[] {
  const leaves = (v: number): boolean => graph.edges.some((e) => e.from === v && e.to !== v)
  return graph.nodes
    .map((_, v) => v)
    .filter((v) => leaves(v) && graph.edges.every((e) => e.to !== v && (e.from !== v || !leaves(e.to))))
}

/** Turn every edge of `v` round, heads and all: `v` then ranks on the other side of its neighbours. */
function turn(graph: Graph, v: number): void {
  for (const e of graph.edges) {
    if (e.from !== v && e.to !== v) continue
    ;[e.from, e.to] = [e.to, e.from]
    ;[e.fromAnchor, e.toAnchor] = [e.toAnchor, e.fromAnchor]
    ;[e.headFrom, e.headTo] = [e.headTo, e.headFrom]
    ;[e.cardFrom, e.cardTo] = [e.cardTo, e.cardFrom]
  }
}

/**
 * Lay out and paint, keeping the drawing that reads best. The ordering
 * counts crossings in the layered model; ports, bus rows and lanes add
 * ones only the drawing shows, so the drawing is what is scored: a line
 * lost behind a box costs most (it cannot be followed at all), a crossing
 * next, a bend last. The author's order wins ties, and a drawing with no
 * crossing is never second-guessed.
 */
function drawBest(graph: Graph, extras: NodeExtra[], limits: Limits): { lay: Layout; canvas: Canvas } | null {
  const draw = (variant: number, split = false): { lay: Layout; canvas: Canvas; cost: number; bends: number } | null => {
    const lay = layout(graph, extras, limits, variant, split)
    if (lay === null) return null
    const canvas = paint(graph, extras, lay)
    let crossings = 0
    for (let i = 0; i < canvas.ch.length; i++) if (canvas.mask[i] !== 0 && canvas.ch[i] === '╫') crossings++
    return { lay, canvas, cost: 1000 * pierced(graph, lay) + Math.max(crossings, crossed(lay)) + tangled(graph, lay), bends: bends(lay) }
  }
  // A free source moves to the far side when the drawing then crosses less.
  // The author's side wins ties.
  // shortcut: greedy, one source at a time in source order; try sets of sources if a diagram needs two moved together.
  const free = freeSources(graph)
  // Last declared first: the first source keeps the side the reader starts on.
  for (const v of free.reverse().slice(0, MAX_TURNS)) {
    const here = draw(0)
    if (here === null || here.cost === 0) break
    turn(graph, v)
    const there = draw(0)
    if (there === null || there.cost >= here.cost) turn(graph, v)
  }
  let best = draw(0)
  // Each order is drawn twice: lanes on the side their direction names,
  // then split across both sides where that parts two that must cross.
  // The second drawing of the first order is always tried: it costs one
  // layout and may bend less. The other orders only when lines cross.
  for (let k = 1; best !== null && (k === 1 || best.cost > 0) && k <= 2 * VARIANTS + 1; k++) {
    const other = draw(k >> 1, k % 2 === 1)
    if (other !== null && (other.cost < best.cost || (other.cost === best.cost && other.bends < best.bends))) best = other
  }
  return best
}

// ------------------------------------------------------------------- drawing
