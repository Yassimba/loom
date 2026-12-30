import type { Canvas } from './canvas.ts'
import type { Anchor, Edge, LineKind } from './graph.ts'
import type { Graph } from './graph.ts'
import { DEFAULT_LIMITS, fitLabel, type Limits, wrapLabel } from './labels.ts'
import {
  edgeText,
  GAP_X,
  GAP_Y,
  half,
  labelCols,
  labelStart,
  MAX_CANVAS_CELLS,
  mid,
  PAD,
  sat,
  type Placed,
} from './layout-geom.ts'
import { computeRanks, type Layered, orderRanks } from './layout-rank.ts'
import {
  assignPositions,
  assignTracks,
  bicliqueKeys,
  busSpans,
  type ChainJog,
  chainJogs,
  clearPorts,
  laneSpans,
  packTracks,
  skipRoutes,
  transitiveEdges,
} from './layout-tracks.ts'
import { stringWidth } from './width.ts'

export { PAD, MAX_CANVAS_CELLS, sat, half, edgeText, type Placed } from './layout-geom.ts'
export { orderRanks } from './layout-rank.ts'

interface NodeSizes {
  boxW: number[]
  boxH: number[]
  layW: number[]
  layH: number[]
  selfLabelW: number[]
  titleW: number[]
  maxLabel: number
  padTrunks: boolean
}

const TRUNK_SPREAD = 10
const TRUNK_MIN = 8

function widenColumn(sizes: NodeSizes, column: number[], least: number, floor: number): boolean {
  const lo = Math.min(...column.map((v) => sizes.boxW[v]))
  const close = column.filter((v) => sizes.boxW[v] - lo <= TRUNK_SPREAD)
  if (close.length < least || lo < floor) return false
  const w = Math.max(...close.map((v) => sizes.boxW[v]))
  for (const v of close) {
    sizes.layW[v] += w - sizes.boxW[v]
    sizes.boxW[v] = w
  }
  return true
}

function padTrunks(graph: Graph, extras: NodeExtra[], ranks: number[], centers: number[], sizes: NodeSizes): boolean {
  const n = graph.nodes.length
  const plain = (v: number): boolean => extras[v].kind === 'plain'
  const degree = new Array<number>(n).fill(0)
  const next = new Array<number>(n).fill(-1)
  for (const e of graph.edges) {
    degree[e.from]++
    degree[e.to]++
    if (ranks[e.to] !== ranks[e.from] + 1 || centers[e.from] !== centers[e.to]) continue
    if (!plain(e.from) || !plain(e.to)) continue
    next[e.from] = next[e.from] === -1 ? e.to : -2
  }
  const hasPrev = new Set(next.filter((v) => v >= 0))
  let padded = false
  for (let head = 0; head < n; head++) {
    if (hasPrev.has(head) || next[head] < 0) continue
    const run: number[] = []
    for (let v = head; v >= 0; v = next[v]) run.push(v)
    padded ||= widenColumn(sizes, run, 3, TRUNK_MIN)
    const inRun = new Set(run)
    for (const side of [-1, 1]) {
      const leaves = graph.edges
        .filter(
          (e) =>
            inRun.has(e.from) && degree[e.to] === 1 && plain(e.to) && Math.sign(centers[e.to] - centers[e.from]) === side,
        )
        .map((e) => e.to)
      if (new Set(leaves.map((v) => ranks[v])).size === leaves.length) {
        padded ||= widenColumn(sizes, leaves, 2, TRUNK_MIN)
      }
    }
  }
  return padded
}

export type NodeExtra =
  | { kind: 'plain'; row?: number }
  | { kind: 'frame'; sub: Canvas }
  | { kind: 'compartments'; sections: string[][] }

export type Hook = 'left' | 'right' | 'below'

export interface Route {
  points: [number, number][]
  hook?: Hook
  labels: { text: string; row: number; x: number; alts?: { row: number; x: number }[] }[]
  laneLabel?: LaneLabel
  through?: Through[]
}

type Through = [number, number, 'v' | 'h' | 'j']

interface Port {
  box: Omit<Placed, 'rank'>
  through: Through[]
  wanted: number
}

type Side = 'top' | 'bottom' | 'left' | 'right'

function framePort(
  sub: Canvas,
  fw: number,
  fh: number,
  titleW: number,
  a: Anchor,
  side: Side,
  used: Set<string>,
  only?: number,
): Port | null {
  const ox = 1 + half(fw - 2 - sub.w)
  const oy = 1 + half(fh - 2 - sub.h)
  const ax = a.x + ox
  const ay = a.y + oy
  const vertical = side === 'bottom' || side === 'top'
  const anchorC = vertical ? ax + half(a.w) : ay + mid(a.h)
  const nearest = (lo: number, hi: number): number[] => {
    const out: number[] = []
    for (let d = 0; d <= hi - lo; d++) {
      if (anchorC + d <= hi) out.push(anchorC + d)
      if (d > 0 && anchorC - d >= lo) out.push(anchorC - d)
    }
    return out.filter((c) => !used.has(`${side}:${c}`) && (side !== 'top' || c > titleW))
  }
  const stub = (c: number): Through[] | null => {
    const through: Through[] = []
    const [from, to] =
      side === 'bottom'
        ? [ay + a.h, fh - 2]
        : side === 'top'
          ? [ay - 1, 1]
          : side === 'right'
            ? [ax + a.w, fw - 2]
            : [ax - 1, 1]
    const step = side === 'left' || side === 'top' ? -1 : 1
    if ((to - from) * step < 1) return null
    for (let k = from; k !== to + step; k += step) {
      const [x, y] = vertical ? [c - ox, k - oy] : [k - ox, c - oy]
      if (x < 0 || y < 0 || x >= sub.w || y >= sub.h) continue
      const i = sub.idx(x, y)
      if (!sub.occupied[i] && sub.ch[i] === ' ') continue
      if (k !== from && sub.role[i] === 'border' && sub.ch[i] === (vertical ? '─' : '│')) {
        through.push(vertical ? [c, k, 'v'] : [k, c, 'h'])
        continue
      }
      return null
    }
    const border = side === 'bottom' ? fh - 1 : side === 'right' ? fw - 1 : 0
    through.push(vertical ? [c, border, 'v'] : [border, c, 'h'])
    return through
  }
  const lo = vertical ? ax + 1 : ay + 1
  const hi = vertical ? ax + a.w - 2 : ay + a.h - 2
  for (const c of only === undefined ? nearest(lo, hi) : nearest(lo, hi).filter((k) => k === only)) {
    const through = stub(c)
    if (through === null) continue
    used.add(`${side}:${c}`)
    const box = { x: ax, y: ay, w: a.w, h: a.h, cx: ax + half(a.w), cy: ay + mid(a.h) }
    if (vertical) box.cx = c
    else box.cy = c
    return { box, through, wanted: anchorC }
  }
  if (only !== undefined) return null
  const [c] = vertical ? nearest(1, fw - 2) : nearest(1, fh - 2)
  const at = c ?? anchorC
  used.add(`${side}:${at}`)
  const box = { x: 0, y: 0, w: fw, h: fh, cx: half(fw), cy: half(fh) }
  if (vertical) box.cx = at
  else box.cy = at
  return { box, through: [], wanted: anchorC }
}

function portAt(port: Port, frame: Placed): Placed & { through: Through[] } {
  const b = port.box
  return {
    x: frame.x + b.x,
    y: frame.y + b.y,
    w: b.w,
    h: b.h,
    cx: frame.x + b.cx,
    cy: frame.y + b.cy,
    rank: frame.rank,
    through: port.through.map(([x, y, k]) => [frame.x + x, frame.y + y, k]),
  }
}

export interface LaneLabel {
  text: string
  y: number
  lo: number
  hi: number
}

interface Plan {
  canvasW: number
  canvasH: number
  routes: Route[]
}

function placeTd(
  ranks: number[],
  maxRank: number,
  byRank: number[][],
  layered: Layered,
  sizes: NodeSizes,
  graph: Graph,
  placed: Placed[],
  extras: NodeExtra[],
  slide: boolean,
): Plan {
  const maxLabel = sizes.maxLabel
  const headPad = (skip: (i: number) => boolean): number[] => {
    const pad = new Array<number>(layered.up.length).fill(0)
    graph.edges.forEach((e, i) => {
      if (e.from === e.to || skip(i)) return
      const text = edgeText(e)
      if (text !== null) pad[e.to] = Math.max(pad[e.to], labelCols(text, maxLabel) + 1)
    })
    return pad
  }
  const isBack = (e: Edge): boolean => e.from !== e.to && ranks[e.to] < ranks[e.from]
  const allAtHead = headPad(() => false)
  let first = assignPositions(layered, sizes.layW, GAP_X, (node) => allAtHead[node])
  if (sizes.padTrunks && padTrunks(graph, extras, ranks, first, sizes)) {
    first = assignPositions(layered, sizes.layW, GAP_X, (node) => allAtHead[node])
  }
  const chainLabel: ({ v: number; w: number; side: number } | null)[] = graph.edges.map(() => null)
  const taken = new Set<number>()
  const layerOf = new Array<number>(layered.up.length).fill(0)
  layered.layers.forEach((row, r) => {
    for (const v of row) layerOf[v] = r
  })
  const extent = (v: number): number => (v < graph.nodes.length ? sizes.layW[v] : 1)
  const slack = (v: number, side: number): number => {
    const row = layered.layers[layerOf[v]]
    const u = row[row.indexOf(v) + side]
    if (u === undefined) return 0
    const reserved = side < 0 ? allAtHead[u] : 0
    return Math.abs(first[u] - first[v]) - half(extent(u)) - half(extent(v)) - 1 - reserved
  }
  graph.edges.forEach((e, i) => {
    const chain = layered.chains[i]
    const text = edgeText(e)
    if (chain.length === 0 || text === null) return
    const namedAtHead = graph.edges.some(
      (o, k) =>
        k !== i && o.to === e.to && o.from !== o.to && ranks[o.from] < ranks[o.to] && layered.chains[k].length === 0 &&
        edgeText(o) === text && o.line === e.line && o.headTo === e.headTo,
    )
    if (namedAtHead) return
    const w = labelCols(text, maxLabel)
    const mid = chain.length >> 1
    let best: { v: number; side: number; dist: number } | null = null
    const onLeg = (v: number, side: number): boolean => {
      const lo = side > 0 ? first[v] + 2 : first[v] - 1 - w
      return graph.edges.some((o, k) => {
        const head = layered.chains[k][0]
        if (!isBack(o) || head === undefined || ranks[o.from] !== layerOf[v] || extras[o.from].kind !== 'plain') return false
        return lo <= Math.max(first[o.from], first[head]) && lo + w > Math.min(first[o.from], first[head])
      })
    }
    chain.forEach((v, k) => {
      for (const side of [1, -1]) {
        if (slack(v, side) < w + 1 || taken.has(v) || layered.shared.has(v) || onLeg(v, side)) continue
        const dist = Math.abs(k - mid)
        if (best === null || dist < best.dist) best = { v, side, dist }
      }
    })
    if (best === null) return
    const { v, side } = best as { v: number; side: number }
    chainLabel[i] = { v, w, side }
    taken.add(v)
  })
  const isSkip = (e: Edge): boolean => e.from !== e.to && ranks[e.to] - ranks[e.from] > 1
  const hookSide = graph.nodes.map((_, j) =>
    graph.edges.some((e, i) => isBack(e) && e.to === j && first[layered.chains[i].at(-1) ?? e.from] > first[j]) ? -1 : 1,
  )
  const sidePorts = (x: number[]): { entry: number[]; exit: number[] } => {
    const entry = new Array<number>(graph.edges.length).fill(0)
    const exit = new Array<number>(graph.edges.length).fill(0)
    const taken = new Set<string>(graph.edges.filter((e) => e.from === e.to).map((e) => `${e.to}:${hookSide[e.to]}`))
    const bl = (j: number): number => sat(x[j], half(sizes.boxW[j]))
    const br = (j: number): number => bl(j) + sizes.boxW[j] - 1
    const clearLeg = (j: number, col: number): boolean =>
      byRank[ranks[j]].every((k) => k === j || Math.min(col, x[j]) - 1 >= br(k) || Math.max(col, x[j]) + 1 <= bl(k))
    const sideOf = (j: number, col: number): number => (col <= bl(j) - 3 ? -1 : col >= br(j) + 3 ? 1 : 0)
    const labelOnLeg = (j: number, col: number): boolean =>
      chainLabel.some((label) => {
        if (label === null || layerOf[label.v] !== ranks[j]) return false
        const lo = label.side > 0 ? x[label.v] + 2 : x[label.v] - 1 - label.w
        return lo <= Math.max(col, x[j]) && lo + label.w > Math.min(col, x[j])
      })
    graph.edges.forEach((e, i) => {
      if (!isBack(e) || extras[e.from].kind !== 'plain') return
      const head = layered.chains[i][0]
      if (head === undefined) return
      const side = sideOf(e.from, x[head])
      if (side === 0 || taken.has(`${e.from}:${side}`) || !clearLeg(e.from, x[head]) || labelOnLeg(e.from, x[head])) return
      const beyond = graph.edges.some(
        (o, k) => k !== i && o.to === e.from && o.from !== o.to && ranks[o.from] < ranks[o.to] && (x[layered.chains[k].at(-1) ?? o.from] - x[head]) * side >= 0,
      )
      if (beyond) return
      taken.add(`${e.from}:${side}`)
      exit[i] = side
    })
    graph.edges.forEach((e, i) => {
      if (!(isSkip(e) || isBack(e)) || extras[e.to].kind !== 'plain') return
      const last = layered.chains[i].at(-1)
      if (last === undefined) return
      const col = x[last]
      const side = sideOf(e.to, col)
      if (side === 0 || taken.has(`${e.to}:${side}`)) return
      const othersJog =
        isSkip(e) &&
        graph.edges.some(
          (o, k) =>
            k !== i && o.to === e.to && o.from !== o.to && ranks[o.from] < ranks[o.to] && Math.abs(x[layered.chains[k].at(-1) ?? o.from] - x[e.to]) > 1,
        )
      if (othersJog || !clearLeg(e.to, col)) return
      taken.add(`${e.to}:${side}`)
      entry[i] = side
    })
    return { entry, exit }
  }
  const labelPad = headPad((i) => chainLabel[i] !== null)
  const labelPadLeft = new Array<number>(layered.up.length).fill(0)
  for (const label of chainLabel) {
    if (label === null) continue
    if (label.side > 0) labelPad[label.v] = label.w + 1
    else labelPadLeft[label.v] = label.w + 1
  }
  graph.nodes.forEach((_, j) => {
    const w = sizes.selfLabelW[j]
    if (!graph.edges.some((e) => e.from === j && e.to === j)) return
    const beyond = w + 3 + (sizes.boxW[j] - half(sizes.boxW[j]))
    if (hookSide[j] > 0) labelPad[j] = Math.max(labelPad[j], beyond)
    else labelPadLeft[j] = Math.max(labelPadLeft[j], w + 3 + half(sizes.boxW[j]))
  })
  const sideLabels: { v: number; to: number; w: number; side: number }[] = []
  sidePorts(first).entry.forEach((side, i) => {
    const text = edgeText(graph.edges[i])
    if (side === 0 || text === null || chainLabel[i] !== null) return
    const v = layered.chains[i].at(-1) as number
    sideLabels.push({ v, to: graph.edges[i].to, w: labelCols(text, maxLabel) + 3, side })
  })
  const busOver = (r: number, p: number): number =>
    graph.edges.filter((e, i) => {
      if (e.from === e.to || ranks[e.from] !== r || ranks[e.to] <= r) return false
      const [a, b] = [first[e.from], first[layered.chains[i][0] ?? e.to]]
      return Math.abs(a - b) > 1 && Math.min(a, b) < p && p < Math.max(a, b)
    }).length
  const portSide = (node: number, band: number, toward: number, atTarget: boolean): number => {
    const cx = first[node]
    const cost = (side: number): number => {
      const p = cx + 2 * side
      const exits = graph.edges.some((e) => e.from === node && ranks[e.to] > ranks[node])
      const jog = atTarget && exits && (toward - cx) * side < 0 ? 1 : 0
      const away = (toward - cx) * side < 0 ? 0.5 : 0
      return busOver(band, p) + jog + away
    }
    return cost(-1) < cost(1) ? -1 : 1
  }
  const exitSide = graph.edges.map((e, i) =>
    isBack(e) ? portSide(e.from, ranks[e.from] - 1, first[layered.chains[i][0] ?? e.to], false) : 0,
  )
  const entrySide = graph.edges.map((e, i) => {
    if (!isBack(e)) return 0
    const last = layered.chains[i].at(-1)
    const toward = last === undefined ? first[e.from] + 2 * exitSide[i] : first[last]
    return portSide(e.to, ranks[e.to], toward, true)
  })
  const shift = new Map<number, number>()
  graph.edges.forEach((e, i) => {
    const chain = layered.chains[i]
    if (!isBack(e) || chain.length === 0) return
    const side =
      first[chain[0]] === first[e.from]
        ? exitSide[i]
        : first[chain[chain.length - 1]] === first[e.to]
          ? entrySide[i]
          : 0
    for (const v of chain) shift.set(v, 2 * side)
  })
  graph.edges.forEach((e, i) => {
    const text = edgeText(e)
    if (!isBack(e) || entrySide[i] >= 0 || text === null || chainLabel[i] !== null) return
    const beyond = labelCols(text, maxLabel) + 4 - half(sizes.layW[e.to])
    labelPadLeft[e.to] = Math.max(labelPadLeft[e.to], beyond)
  })
  const place = (): number[] =>
    assignPositions(
      layered,
      sizes.layW,
      GAP_X,
      (node) => labelPad[node],
      (v) => shift.get(v) ?? 0,
      (node) => labelPadLeft[node],
    )
  const extentOf = (v: number): number => (v < graph.nodes.length ? sizes.layW[v] : 1)
  const extentsOf = (c: number[]): [number, number, number] => {
    let lo = Number.POSITIVE_INFINITY
    let box = 0
    let text = 0
    c.forEach((x, v) => {
      lo = Math.min(lo, x - half(extentOf(v)) - labelPadLeft[v])
      box = Math.max(box, x + extentOf(v) - half(extentOf(v)))
      text = Math.max(text, x + labelPad[v])
    })
    return [lo, box, text]
  }
  let centers = place()
  for (let pass = 0; pass < 2; pass++) {
    let again = false
    for (const s of sideLabels) {
      const pad = s.side > 0 ? labelPadLeft : labelPad
      const leg = Math.abs(centers[s.to] - centers[s.v]) - half(sizes.layW[s.to])
      if (pad[s.v] >= s.w || leg >= s.w) continue
      pad[s.v] = s.w
      again = true
    }
    if (!again) break
    centers = place()
  }
  const labelFlipped = new Set<number>()
  const single = graph.nodes.map((_, v) => {
    const list = graph.edges.filter((e, i) => e.to === v && e.from !== v && !isBack(e) && chainLabel[i] === null && edgeText(e) !== null)
    if (list.length !== 1 || labelPadLeft[v] !== 0 || sizes.selfLabelW[v] !== 0) return 0
    const row = layered.layers[layerOf[v]]
    const prev = row[row.indexOf(v) - 1]
    return prev !== undefined && prev < graph.nodes.length && labelPad[prev] > 0 ? 0 : labelPad[v]
  })
  let [lo, box, text] = extentsOf(centers)
  single.forEach((w, v) => {
    if (w === 0) return
    labelPad[v] = 0
    labelPadLeft[v] = w
    const next = place()
    const [nextLo, nextBox, nextText] = extentsOf(next)
    const narrower = nextBox < box || (nextBox === box && Math.max(nextBox, nextText) < Math.max(box, text))
    if (narrower && nextLo >= lo) {
      ;[lo, box, text] = [nextLo, nextBox, nextText]
      centers = next
      labelFlipped.add(v)
    } else {
      labelPad[v] = w
      labelPadLeft[v] = 0
    }
  })
  const boxL = (j: number): number => sat(centers[j], half(sizes.boxW[j]))
  const boxR = (j: number): number => boxL(j) + sizes.boxW[j] - 1
  const port = (node: number, side: number): number =>
    Math.max(boxL(node) + 1, Math.min(boxR(node) - 1, centers[node] + 2 * side))
  const exitPort = (node: number, side: number): number => {
    const past = boxL(node) + sizes.titleW[node] + 1
    return Math.max(port(node, side), past <= boxR(node) - 1 ? past : 0)
  }
  graph.edges.forEach((e, i) => {
    const chain = layered.chains[i]
    if (!isBack(e) || extras[e.from].kind !== 'plain' || chain.length === 0) return
    const col = centers[chain[0]]
    const side = Math.sign(col - centers[e.from])
    if (side === 0 || Math.abs(col - exitPort(e.from, side)) <= 1) return
    const outer = side < 0 ? 0 : -1
    if (layered.layers[ranks[e.from]].at(outer) !== e.from) return
    if (chain.some((v) => centers[v] !== col || layered.shared.has(v) || layered.layers[layerOf[v]].at(outer) !== v)) return
    const left = centers[e.from] - half(sizes.boxW[e.from])
    const next = side < 0 ? left - 3 : left + sizes.boxW[e.from] + 2
    if ((next - col) * side <= 0) return
    const candidate = [...centers]
    for (const v of chain) candidate[v] = next
    const ports = sidePorts(candidate)
    if (ports.exit[i] !== side) return
    const entry = sidePorts(centers).entry[i]
    if (entry !== 0 && ports.entry[i] !== entry) return
    centers = candidate
  })
  const roomAt = (v: number, x: number): boolean => {
    const lo = (u: number, at: number): number => at - half(extentOf(u)) - labelPadLeft[u]
    const hi = (u: number, at: number): number => Math.max(at + extentOf(u) - half(extentOf(u)), at + labelPad[u])
    const gap = (a: number, b: number): number => (a < graph.nodes.length && b < graph.nodes.length ? GAP_X - 1 : 0)
    const row = layered.layers[layerOf[v]]
    const [l, r] = [row[row.indexOf(v) - 1], row[row.indexOf(v) + 1]]
    return (
      (l === undefined || hi(l, centers[l]) + gap(l, v) < lo(v, x)) && (r === undefined || hi(v, x) + gap(v, r) < lo(r, centers[r]))
    )
  }
  graph.edges.forEach((e, i) => {
    const chain = layered.chains[i]
    if (!isBack(e) || chain.length === 0) return
    const col = centers[chain[0]]
    if (chain.some((v) => centers[v] !== col || layered.shared.has(v))) return
    const other = graph.edges.some((o, k) => k !== i && isBack(o) && o.to === e.to && entrySide[k] === -entrySide[i])
      ? []
      : [port(e.to, -entrySide[i])]
    const ports = [exitPort(e.from, exitSide[i]), port(e.to, entrySide[i]), ...other]
    if (ports.slice(0, 2).includes(col)) return
    const before = JSON.stringify(sidePorts(centers))
    for (const [k, next] of ports.entries()) {
      if (!chain.every((v) => roomAt(v, next))) continue
      const candidate = [...centers]
      for (const v of chain) candidate[v] = next
      if (JSON.stringify(sidePorts(candidate)) !== before) continue
      centers = candidate
      if (k === 2) entrySide[i] = -entrySide[i]
      return
    }
  })
  graph.nodes.forEach((_, t) => {
    if (graph.edges.some((e) => e.from === t)) return
    const straight = graph.edges.some(
      (e) =>
        e.to === t &&
        ranks[e.to] === ranks[e.from] + 1 &&
        graph.edges.filter((o) => o.from === e.from).length === 1 &&
        centers[e.from] > boxL(t) &&
        centers[e.from] < boxR(t),
    )
    if (straight) return
    for (const [i, e] of graph.edges.entries()) {
      const last = layered.chains[i].at(-1)
      if (e.to !== t || !isSkip(e) || last === undefined) continue
      const col = centers[last]
      const d = col <= boxL(t) ? col - boxL(t) - 1 : col >= boxR(t) ? col - boxR(t) + 1 : 0
      if (d === 0 || Math.abs(d) > half(sizes.boxW[t]) || !roomAt(t, centers[t] + d)) continue
      centers[t] += d
      return
    }
  })
  for (const row of slide ? layered.layers : []) {
    for (const t of row) {
      if (t >= graph.nodes.length || extras[t].kind !== 'plain') continue
      const cols = graph.edges.flatMap((e, i) => (e.to === t && e.from !== t && !isBack(e) ? [centers[layered.chains[i].at(-1) ?? e.from]] : []))
      if (cols.length === 0) continue
      const [lo, hi] = [Math.min(...cols), Math.max(...cols)]
      const short = cols.length === 1 ? 0 : hi - lo + 3 - sizes.boxW[t]
      if (short > 0 && short <= 2 && sizes.layW[t] === sizes.boxW[t]) {
        const was = sizes.boxW[t]
        sizes.boxW[t] = sizes.layW[t] = was + 2
        if (!roomAt(t, centers[t])) sizes.boxW[t] = sizes.layW[t] = was
      }
      const reach = cols.length === 1 ? 0 : half(sizes.boxW[t]) - 1
      const d = lo < centers[t] - reach ? lo - (centers[t] - reach) : hi > centers[t] + reach ? hi - (centers[t] + reach) : 0
      if (d === 0 || hi - lo > 2 * reach || centers[t] + d - half(sizes.boxW[t]) < 0 || !roomAt(t, centers[t] + d)) continue
      centers[t] += d
    }
  }
  let margin = Math.max(0, -extentsOf(centers)[0])
  graph.edges.forEach((e, i) => {
    const text = edgeText(e)
    if (!isBack(e) || entrySide[i] >= 0 || text === null || chainLabel[i] !== null) return
    margin = Math.max(margin, labelCols(text, maxLabel) + 1 - port(e.to, -1))
  })
  for (const v of labelFlipped) margin = Math.max(margin, labelPadLeft[v] - centers[v])
  for (let v = 0; v < centers.length; v++) centers[v] += margin
  clearPorts(graph, layered, centers, sizes.layW, (node) =>
    graph.edges.flatMap((e, i) => (isBack(e) && e.from === node ? [exitPort(node, exitSide[i])] : [])),
  )

  const isFwd = (e: Edge): boolean => e.from !== e.to && ranks[e.to] === ranks[e.from] + 1
  const edgeEntryX = new Array<number>(graph.edges.length).fill(-1)
  const edgeLabelLeft = new Array<boolean>(graph.edges.length).fill(false)
  const labelW = (i: number): number => {
    if (chainLabel[i] !== null) return -1
    const text = edgeText(graph.edges[i])
    return text === null ? -1 : labelCols(text, maxLabel)
  }
  const { entry: sideEntry, exit: sideExit } = sidePorts(centers)
  const into: number[][] = graph.nodes.map(() => [])
  graph.edges.forEach((e, i) => {
    if ((isSkip(e) && sideEntry[i] === 0) || isFwd(e)) into[e.to].push(i)
  })
  graph.nodes.forEach((_, t) => {
    const entries = into[t]
    if (entries.length === 0) return
    const cx = centers[t]
    const left = boxL(t)
    const right = boxR(t)
    const arrives = (i: number): number => centers[layered.chains[i].at(-1) ?? graph.edges[i].from]
    type Item = { slot: number; w: number; edges: number[]; key: number }
    const item = (edges: number[], key: number): Item => ({
      slot: 0,
      w: Math.max(...edges.map(labelW)),
      edges,
      key,
    })
    const fwds = entries.filter((i) => isFwd(graph.edges[i]))
    const over = (i: number): boolean => arrives(i) > left && arrives(i) < right
    const flanked = fwds.some((i) => arrives(i) <= left) && fwds.some((i) => arrives(i) >= right)
    const plain = fwds.every((i) => edgeText(graph.edges[i]) === edgeText(graph.edges[fwds[0]]))
    const someJog = fwds.some((i) => !over(i) || flanked)
    const jogging = fwds.filter((i) => !over(i) || flanked || (plain && someJog))
    const centreDrop = fwds.find((i) => over(i) && Math.abs(arrives(i) - cx) <= 1 && !jogging.includes(i))
    const host = jogging.length > 0 ? jogging : centreDrop === undefined ? [] : [centreDrop]
    const alike = (i: number, k: number): boolean =>
      graph.edges[i].line === graph.edges[k].line &&
      graph.edges[i].headTo === graph.edges[k].headTo &&
      edgeText(graph.edges[i]) === edgeText(graph.edges[k])
    const joins = entries.filter((i) => isSkip(graph.edges[i]) && host.length > 0 && host.some((k) => alike(i, k)))
    const merged = [...host, ...joins]
    const loose = entries.filter((i) => !merged.includes(i))
    const byArrival: number[][] = []
    for (const i of loose) {
      const g = byArrival.find((group) => isSkip(graph.edges[i]) && isSkip(graph.edges[group[0]]) && arrives(group[0]) === arrives(i) && alike(i, group[0]))
      if (g === undefined) byArrival.push([i])
      else g.push(i)
    }
    let items: Item[] = byArrival.map((group) => item(group, arrives(group[0])))
    const groups: number[][] = []
    for (const i of merged) {
      const g = groups.find((group) => alike(i, group[0]))
      if (g === undefined) groups.push([i])
      else g.push(i)
    }
    for (const group of groups) {
      const hosts = group.filter((i) => host.includes(i))
      const anchors = hosts.length > 0 ? hosts : group
      const drop = anchors.find((i) => over(i) && Math.abs(arrives(i) - cx) <= 1)
      items.push(item(group, drop === undefined ? Math.round(anchors.reduce((a, i) => a + centers[graph.edges[i].from], 0) / anchors.length) : cx))
    }
    const returns = graph.edges.flatMap((e, i) => (isBack(e) && e.from === t && sideExit[i] === 0 ? [exitPort(t, exitSide[i])] : []))
    const legs = graph.edges.flatMap((e, k) => {
      const v = e.from === t && sideExit[k] < 0 ? layered.chains[k][0] : e.to === t && sideEntry[k] < 0 ? layered.chains[k].at(-1) : undefined
      return v === undefined ? [] : [centers[v] + 1]
    })
    const free = Math.max(
      Number.MIN_SAFE_INTEGER,
      ...legs,
      ...layerOf.flatMap((r, v) => (r === ranks[t] && v !== t && centers[v] < cx ? [(v < graph.nodes.length ? boxR(v) : centers[v]) + 1] : [])),
    )
    const walk = (list: Item[], packed = false, spill = false): { cols: number[]; lefts: boolean[] } | null => {
      list.sort((a, b) => a.key - b.key || a.edges[0] - b.edges[0])
      const fixed = list.filter((it) => it.key > left && it.key < right)
      for (const item of fixed) item.slot = Math.abs(item.key - cx) <= 1 ? cx : item.key
      const spread = (group: Item[], lo: number, hi: number): void => {
        group.forEach((item, i) => {
          const at = packed ? left + 1 : lo + Math.round(((hi - lo) * (i + 1)) / (group.length + 1))
          item.slot = Math.max(left + 1, Math.min(right - 1, at))
        })
      }
      spread(
        list.filter((it) => it.key <= left),
        left,
        fixed.length > 0 ? Math.max(left, fixed[0].slot - 2) : right,
      )
      spread(
        list.filter((it) => it.key >= right),
        fixed.length > 0 ? Math.min(right, fixed[fixed.length - 1].slot + 2) : left,
        right,
      )
      const cols: number[] = []
      const lefts: boolean[] = []
      let cursor = left
      for (const [i, item] of list.entries()) {
        const flipped = i === 0 && item.w >= 0 && labelFlipped.has(t)
        const x = Math.max(item.slot, cursor, flipped ? cx : 0)
        if (x > right - 1) return null
        const next = list[i + 1]?.slot ?? Number.MAX_SAFE_INTEGER
        const w = item.w
        const hides = returns.some((c) => c > x && c < x + w + 2)
        const behind = (spill || hides) && i === 0 ? Math.min(cursor, free) : cursor
        if (w >= 0 && (flipped || ((x + w + 3 > next || hides) && x - behind >= w + 1))) {
          lefts.push(true)
          cursor = x + 2
        } else {
          lefts.push(false)
          cursor = w >= 0 ? x + w + 3 : x + 2
        }
        cols.push(x)
      }
      return { cols, lefts }
    }
    let fit = walk(items) ?? walk(items, true) ?? walk(items, false, true)
    if (fit === null && fwds.length > jogging.length && fwds.every((i) => alike(i, fwds[0]))) {
      const held = items.filter((it) => fwds.includes(it.edges[0]))
      items = [
        ...items.filter((it) => !held.includes(it)),
        item(
          held.flatMap((it) => it.edges),
          cx,
        ),
      ]
      fit = walk(items)
    }
    if (fit !== null) {
      items.forEach((it, i) => {
        for (const ei of it.edges) {
          edgeEntryX[ei] = fit.cols[i]
          edgeLabelLeft[ei] = fit.lefts[i]
        }
      })
      return
    }
    const straight = entries.find((i) => isSkip(graph.edges[i]) && arrives(i) === cx)
    const centred = straight === undefined ? fwds : [straight]
    const reach = centred.length > 0 ? Math.max(cx, ...centred.map((i) => cx + 1 + labelW(i))) : -1
    for (const si of entries) {
      if (centred.includes(si)) {
        edgeEntryX[si] = cx
        continue
      }
      const clear = reach === -1 ? cx + 2 : reach + 2
      const fromLeft = arrives(si) < cx
      const leftOk = cx - 2 >= left + 1
      const rightOk = clear <= right - 1
      if ((fromLeft && leftOk) || (!rightOk && leftOk)) {
        edgeEntryX[si] = cx - 2
        edgeLabelLeft[si] = true
      } else if (rightOk) edgeEntryX[si] = clear
      else edgeEntryX[si] = cx
    }
  })
  graph.nodes.forEach((_, n) => {
    const extra = extras[n]
    if (extra.kind !== 'frame') return
    const drops = graph.edges.flatMap((e, i) => (e.to === n && !isBack(e) && !isSkip(e) ? [i] : []))
    const ins = drops.filter((i) => graph.edges[i].toAnchor !== undefined)
    if (new Set(ins.map((i) => graph.edges[i].toAnchor?.node)).size < 2) return
    const left = sat(centers[n], half(sizes.boxW[n]))
    const inner = left + 1 + half(sizes.boxW[n] - 2 - extra.sub.w)
    for (const i of ins) {
      const a = graph.edges[i].toAnchor as Anchor
      edgeEntryX[i] = inner + a.x + half(a.w)
    }
    const taken = ins.map((i) => edgeEntryX[i])
    for (const i of drops.filter((k) => !ins.includes(k))) {
      const x = edgeEntryX[i] === -1 ? centers[n] : edgeEntryX[i]
      const free = Array.from({ length: sizes.boxW[n] - 2 }, (_, k) => left + 1 + k)
        .filter((c) => taken.every((t) => Math.abs(t - c) >= 2))
        .sort((a, b) => Math.abs(a - x) - Math.abs(b - x))
      if (free.length > 0) edgeEntryX[i] = free[0]
      taken.push(edgeEntryX[i])
    }
  })
  const spill = Math.max(0, ...edgeEntryX.map((x, i) => (x >= 0 && edgeLabelLeft[i] ? labelW(i) + 1 - x : 0)))
  for (let v = 0; v < centers.length; v++) centers[v] += spill
  edgeEntryX.forEach((x, i) => {
    if (x >= 0) edgeEntryX[i] = x + spill
  })
  graph.edges.forEach((e, i) => {
    const chain = layered.chains[i]
    const x = edgeEntryX[i]
    if (!isSkip(e) || chain.length === 0 || x < 0 || sideEntry[i] !== 0) return
    const col = centers[chain[0]]
    if (col === x || chain.some((v) => centers[v] !== col || layered.shared.has(v) || !roomAt(v, x))) return
    const candidate = [...centers]
    for (const v of chain) candidate[v] = x
    if (JSON.stringify(sidePorts(candidate)) !== JSON.stringify(sidePorts(centers))) return
    centers = candidate
  })
  const straighten = (v: number): boolean => {
    const touching = [...graph.edges.entries()].filter(([, e]) => e.from !== e.to && (e.from === v || e.to === v))
    const own = touching.filter(([, e]) => !(isBack(e) && e.to === v))
    if (own.length !== 1) return false
    const [i, e] = own[0]
    const x = edgeEntryX[i]
    if (e.from !== v || !isFwd(e) || x < 0 || x === centers[v] || x - half(sizes.boxW[v]) < 0 || !roomAt(v, x)) return false
    const candidate = [...centers]
    candidate[v] = x
    if (touching.length > 1) {
      for (const [k, o] of touching) {
        const chain = layered.chains[k]
        const out = x - half(sizes.boxW[v]) - 3
        if (!isBack(o) || chain.length === 0 || centers[chain[0]] <= out || centers[chain[0]] >= x) continue
        if (out < 0 || chain.some((u) => centers[u] !== centers[chain[0]] || layered.shared.has(u) || !roomAt(u, out))) return false
        for (const u of chain) candidate[u] = out
      }
      const next = sidePorts(candidate)
      const kept = graph.edges.every((o, k) => next.exit[k] === sideExit[k] && (next.entry[k] === sideEntry[k] || (isBack(o) && o.to === v)))
      if (!kept || touching.some(([k, o]) => isBack(o) && next.entry[k] === 0)) return false
      for (const [k, o] of touching) if (isBack(o)) sideEntry[k] = next.entry[k]
    }
    centers = candidate
    return true
  }
  while (graph.nodes.filter((_, v) => straighten(v)).length > 0);
  graph.edges.forEach((e, i) => {
    if (!isBack(e)) return
    edgeEntryX[i] = port(e.to, entrySide[i])
    edgeLabelLeft[i] = entrySide[i] < 0
  })
  const edgeExitX = new Array<number>(graph.edges.length).fill(-1)
  graph.edges.forEach((e, i) => {
    if (!isBack(e)) return
    const next = layered.chains[i].length > 0 ? centers[layered.chains[i][0]] : edgeEntryX[i]
    const exit = exitPort(e.from, exitSide[i])
    edgeExitX[i] = sideExit[i] !== 0 ? next : Math.abs(exit - next) <= 1 ? next : exit
  })
  graph.edges.forEach((e, i) => {
    if (sideEntry[i] !== 0) {
      edgeEntryX[i] = centers[layered.chains[i].at(-1) as number]
      edgeLabelLeft[i] = false
    }
  })
  const jogs = chainJogs(graph, ranks, layered, centers, (e, i) => {
    if (isSkip(e)) return { exit: centers[e.from], entry: edgeEntryX[i] }
    return isBack(e) ? { exit: edgeExitX[i], entry: edgeEntryX[i] } : null
  })
  const jogTrack = new Map<ChainJog, number>()

  const edgeBus = new Array<number>(graph.edges.length).fill(0)
  const busTracks = new Array<number>(maxRank + 1).fill(0)
  for (let r = 0; r < maxRank; r++) {
    const spans = busSpans(graph, ranks, centers, r, false, (i) =>
      edgeEntryX[i] === -1 ? centers[graph.edges[i].to] : edgeEntryX[i],
    )
    const bandJogs = jogs.filter((j) => j.band === r)
    spans.push(...bandJogs)
    if (spans.length === 0) continue
    const back = spans.filter((s) => isBack(graph.edges[s.edge]))
    const fwd = spans.filter((s) => !isBack(graph.edges[s.edge]))
    const base = graph.edges.some((e) => isBack(e) && ranks[e.to] === r) ? 1 : 0
    const b = assignTracks(back)
    for (const [idx, slot] of b.assigned) edgeBus[idx] = base + slot
    const f = assignTracks(fwd)
    for (const [idx, slot] of f.assigned) edgeBus[idx] = base + b.count + slot
    for (const j of bandJogs) jogTrack.set(j, edgeBus[j.edge])
    busTracks[r] = base + b.count + f.count
  }

  const rankH = byRank.map((row) =>
    row.length === 0 ? 3 : Math.max(...row.map((i) => sizes.boxH[i])),
  )
  const rankY = new Array<number>(maxRank + 1).fill(0)
  for (let r = 1; r <= maxRank; r++) {
    rankY[r] = rankY[r - 1] + rankH[r - 1] + Math.max(GAP_Y, busTracks[r - 1] + 1)
  }
  const canvasH = rankY[maxRank] + rankH[maxRank]
  const bandEnd = Array.from({ length: maxRank + 1 }, (_, r) => rankY[r] + rankH[r])
  const jogRoute = skipRoutes(graph, jogs, (j) => bandEnd[j.band] + (jogTrack.get(j) ?? 0))

  let diagramW = 1
  for (let v = graph.nodes.length; v < centers.length; v++) diagramW = Math.max(diagramW, centers[v] + 1)
  byRank.forEach((row, r) => {
    for (const idx of row) {
      const w = sizes.boxW[idx]
      const h = sizes.boxH[idx]
      const cx = centers[idx]
      const x = sat(cx, half(w))
      const y = rankY[r] + half(rankH[r] - h)
      placed[idx] = { x, y, w, h, cx, cy: y + mid(h), rank: r }
      diagramW = Math.max(diagramW, x + w)
      if (sizes.selfLabelW[idx] > 0) diagramW = Math.max(diagramW, x + w + 4 + sizes.selfLabelW[idx])
    }
  })

  const edgeLabelAt = chainLabel.map((label) => {
    if (label === null) return null
    const { v, w, side } = label
    const r = layerOf[v]
    return { row: rankY[r] + half(rankH[r]), x: side > 0 ? centers[v] + 2 : centers[v] - 1 - w }
  })
  let contentW = diagramW
  graph.edges.forEach((e, i) => {
    if (e.from === e.to) {
      if (hookSide[e.from] > 0) contentW = Math.max(contentW, placed[e.from].x + placed[e.from].w + 2)
      return
    }
    const label = chainLabel[i]
    if (label !== null) {
      contentW = Math.max(contentW, (edgeLabelAt[i] as { x: number }).x + label.w)
    } else if (ranks[e.to] > ranks[e.from]) {
      const text = edgeText(e)
      if (text !== null) contentW = Math.max(contentW, Math.max(placed[e.to].cx, edgeEntryX[i]) + 2 + labelCols(text, maxLabel))
    } else {
      const text = edgeText(e)
      if (text !== null) {
        contentW = Math.max(contentW, edgeEntryX[i] + 2 + labelCols(text, maxLabel))
      }
    }
  })

  const routes = graph.edges.map((edge, i): Route => {
    const from = placed[edge.from]
    const to = placed[edge.to]
    if (edge.from === edge.to) return selfRoute(from, edge, maxLabel, hookSide[edge.from] < 0 ? 'left' : 'right')
    if (isBack(edge)) {
      return backChainRoute(from, to, edge, edgeExitX[i], edgeEntryX[i], jogRoute[i], edgeLabelLeft[i], edgeLabelAt[i], maxLabel, sideEntry[i], sideExit[i])
    }
    if (isSkip(edge)) {
      return chainRoute(from, to, edge, edgeEntryX[i], jogRoute[i], edgeLabelLeft[i], edgeLabelAt[i], maxLabel, sideEntry[i])
    }
    return forwardRoute(from, to, edge, bandEnd[from.rank] + edgeBus[i], edgeEntryX[i], edgeLabelLeft[i], maxLabel)
  })
  sideArrivals(graph, extras, placed, routes, isBack)
  const pierce = (end: 0 | 1): void => {
    const at = (i: number): [number, number] | undefined => routes[i].points.at(end === 0 ? 0 : -1)
    const anchorOf = (i: number): Anchor | undefined => (end === 0 ? graph.edges[i].fromAnchor : graph.edges[i].toAnchor)
    graph.edges.forEach((e, i) => {
      const n = end === 0 ? e.from : e.to
      const [extra, frame, tip, a] = [extras[n], placed[n], at(i), anchorOf(i)]
      const next = routes[i].points.at(end === 0 ? 1 : -2)
      if (extra.kind !== 'frame' || a === undefined || tip === undefined || next?.[0] !== tip[0]) return
      if (tip[1] !== (end === 0 ? frame.y + frame.h - 1 : frame.y - 1)) return
      const twins = graph.edges.flatMap((_, k) => (at(k)?.[0] === tip[0] && at(k)?.[1] === tip[1] ? [k] : []))
      if (twins.some((k) => anchorOf(k)?.node !== a.node)) return
      const port = framePort(extra.sub, frame.w, frame.h, sizes.titleW[n], a, end === 0 ? 'bottom' : 'top', new Set(), tip[0] - frame.x)
      if (port === null) return
      tip[1] = frame.y + port.box.y + (end === 0 ? port.box.h - 1 : -1)
      routes[i].through = [...(routes[i].through ?? []), ...port.through.map(([x, y, k]): Through => [x + frame.x, y + frame.y, k])]
    })
  }
  pierce(0)
  pierce(1)
  return { canvasW: contentW, canvasH, routes }
}

function sideArrivals(graph: Graph, extras: NodeExtra[], placed: Placed[], routes: Route[], isBack: (e: Edge) => boolean): void {
  const clearOfBoxes = (x0: number, x1: number, y0: number, y1: number): boolean =>
    placed.every((p) => x1 < p.x || p.x + p.w - 1 < x0 || y1 < p.y || p.y + p.h - 1 < y0)
  const clearOfRoutes = (skip: number, x0: number, x1: number, y0: number, y1: number): boolean =>
    routes.every(
      (r, k) =>
        k === skip ||
        r.points.every((a, j) => {
          if (j === 0) return true
          const b = r.points[j - 1]
          const [sx0, sx1] = [Math.min(a[0], b[0]), Math.max(a[0], b[0])]
          const [sy0, sy1] = [Math.min(a[1], b[1]), Math.max(a[1], b[1])]
          return x1 < sx0 || sx1 < x0 || y1 < sy0 || sy1 < y0
        }),
    )
  const taken = new Set<string>()
  graph.edges.forEach((e, i) => {
    const [from, to] = [placed[e.from], placed[e.to]]
    if (e.from === e.to || isBack(e) || to.rank !== from.rank + 1 || e.label !== null) return
    if (extras[e.from].kind !== 'plain' || extras[e.to].kind !== 'plain') return
    const right = from.x > to.x + to.w
    const left = from.x + from.w < to.x
    if (!right && !left) return
    const others = graph.edges.filter((o, k) => k !== i && o.to === e.to && o.from !== o.to)
    if (others.length === 0 || others.some((o) => o.line === e.line)) return
    const key = `${e.to}:${right ? 'r' : 'l'}`
    if (taken.has(key)) return
    const [bx, by, cy] = [from.cx, from.y + from.h, to.cy]
    const head = right ? to.x + to.w : to.x - 1
    const [hx0, hx1] = [Math.min(bx, head), Math.max(bx, head)]
    if (!clearOfBoxes(bx, bx, by, cy) || !clearOfBoxes(hx0, hx1, cy, cy)) return
    if (!clearOfRoutes(i, bx, bx, by, cy) || !clearOfRoutes(i, hx0, hx1, cy, cy)) return
    taken.add(key)
    routes[i] = {
      points: [
        [bx, by - 1],
        [bx, cy],
        [head, cy],
      ],
      labels: [],
    }
  })
}

function placeLr(
  ranks: number[],
  maxRank: number,
  byRank: number[][],
  layered: Layered,
  sizes: NodeSizes,
  graph: Graph,
  placed: Placed[],
  extras: NodeExtra[],
  split: boolean,
): Plan {
  if (sizes.padTrunks && graph.edges.every((e) => ranks[e.to] === ranks[e.from] + 1)) {
    byRank.forEach((row, r) => {
      const styles = new Set(graph.edges.filter((e) => ranks[e.from] === r && e.from !== e.to).map((e) => e.line))
      if (styles.size <= 1) widenColumn(sizes, row.filter((i) => extras[i].kind === 'plain'), 2, 1)
    })
  }
  const colOf = (i: number): number => sizes.boxW[i] + (sizes.selfLabelW[i] > 0 ? 1 + sizes.selfLabelW[i] : 0)
  const colW = byRank.map((row) => (row.length === 0 ? 0 : Math.max(...row.map(colOf))))

  type Ends = [Port | null, Port | null]
  const resolve = (sides: (i: number) => [Side, Side] | null): Ends[] => {
    const used = graph.nodes.map(() => new Set<string>())
    const shared = new Map<string, Port>()
    return graph.edges.map((e, i): Ends => {
      const s = sides(i)
      if (s === null) return [null, null]
      const port = (n: number, a: Anchor | undefined, side: Side, out: boolean): Port | null => {
        const extra = extras[n]
        if (a === undefined || extra.kind !== 'frame') return null
        const key = `${n}:${side}:${a.node}:${out}`
        let p = shared.get(key)
        if (p === undefined) {
          p = framePort(extra.sub, sizes.boxW[n], sizes.boxH[n], sizes.titleW[n], a, side, used[n]) as Port
          if (p.through.length === 0) {
            const vertical = side === 'top' || side === 'bottom'
            const fallbackKey = `${n}:${side}:${out}:${vertical ? '' : p.wanted}`
            const prior = shared.get(fallbackKey)
            if (prior !== undefined) {
              used[n].delete(`${side}:${vertical ? p.box.cx : p.box.cy}`)
              p = prior
            } else shared.set(fallbackKey, p)
          }
          shared.set(key, p)
        }
        return p
      }
      return [port(e.from, e.fromAnchor, s[0], true), port(e.to, e.toAnchor, s[1], false)]
    })
  }
  const forward = (e: Edge): boolean => e.from !== e.to && ranks[e.to] > ranks[e.from]
  let ends = resolve((i) => (forward(graph.edges[i]) ? ['right', 'left'] : null))
  const delta = (i: number, end: 0 | 1): number => {
    const p = ends[i][end]
    const node = end === 0 ? graph.edges[i].from : graph.edges[i].to
    return p === null ? 0 : p.box.cy - mid(sizes.boxH[node])
  }
  const align = new Map<number, number>()
  const lead = new Map<number, number>()
  const adjacentOut = (v: number): number[] => graph.edges.flatMap((e, i) => (e.from === v && e.to !== v && ranks[e.to] === ranks[v] + 1 ? [i] : []))
  for (const v of graph.nodes.map((_, v) => v).sort((a, b) => ranks[b] - ranks[a])) {
    const outs = adjacentOut(v)
    const ported = outs.filter((i) => ends[i][1] !== null)
    const mean = Math.round(ported.reduce((s, i) => s + delta(i, 1) - delta(i, 0), 0) / ported.length)
    const next = outs.length === 1 ? graph.edges[outs[0]].to : -1
    if (ported.length > 0 && ported.length === outs.length && mean !== 0) lead.set(v, mean)
    else if (next >= 0 && lead.has(next) && graph.edges.filter((e) => e.to === next).length === 1) lead.set(v, lead.get(next) as number)
  }
  const chained = (v: number): boolean => {
    const into = graph.edges.filter((e) => e.to === v)
    return into.length === 1 && lead.get(into[0].from) === lead.get(v) && graph.edges.filter((e) => e.from === v || e.to === v).every((e) => Math.abs(ranks[e.to] - ranks[e.from]) === 1)
  }
  for (const v of graph.nodes.map((_, v) => v).sort((a, b) => ranks[a] - ranks[b])) {
    if (lead.has(v) && chained(v)) {
      align.set(v, lead.get(v) as number)
      continue
    }
    const wants = graph.edges.flatMap((e, i) =>
      e.to === v && e.from !== v && ranks[e.from] + 1 === ranks[v] ? [delta(i, 0) - delta(i, 1) + (align.get(e.from) ?? 0)] : [],
    )
    if (wants.length > 0 && wants[0] !== 0 && wants.every((w) => w === wants[0])) align.set(v, wants[0])
    if (wants.length > 0 || graph.edges.some((e) => e.to === v)) continue
    const outs = graph.edges.flatMap((e, i) =>
      e.from === v && e.to !== v && ranks[e.to] === ranks[v] + 1 && ends[i][1] !== null ? [delta(i, 1) - delta(i, 0)] : [],
    )
    const mean = Math.round(outs.reduce((s, w) => s + w, 0) / outs.length)
    if (outs.length > 0 && mean !== 0) align.set(v, mean)
    else if (lead.has(v)) align.set(v, lead.get(v) as number)
  }
  const loops = new Set(graph.edges.filter((e) => e.from === e.to).map((e) => e.from))
  const layH = sizes.layH.map((h, i) => (loops.has(i) ? h + 4 : h))
  const centers = assignPositions(layered, layH, 1, undefined, (v) => align.get(v) ?? 0)
  for (const row of byRank) {
    const order = [...row].sort((a, b) => centers[a] - centers[b])
    order.forEach((v, i) => {
      const extra = extras[v]
      if (extra.kind === 'plain' && extra.row !== undefined) centers[v] = Math.max(centers[v], extra.row)
      if (i > 0) {
        const u = order[i - 1]
        centers[v] = Math.max(centers[v], centers[u] - mid(layH[u]) + layH[u] + 1 + mid(layH[v]))
      }
    })
  }

  const isSkip = (e: Edge): boolean => e.from !== e.to && ranks[e.to] - ranks[e.from] > 1
  const boxTop = (i: number): number => sat(centers[i], mid(sizes.boxH[i]))
  const rowOffsets = (pick: (e: Edge, v: number) => boolean): Map<number, number> => {
    const out = new Map<number, number>()
    graph.nodes.forEach((_, v) => {
      const rows = sizes.boxH[v] - 2
      if (rows < 2) return
      const kinds: string[] = []
      const edges = graph.edges.flatMap((e, i) => (e.from !== e.to && pick(e, v) ? [i] : []))
      if (new Set(edges.map((i) => graph.edges[i].from)).size > 1) return
      if (new Set(edges.map((i) => graph.edges[i].fromAnchor?.node)).size > 1) return
      const read = (i: number): string => `${graph.edges[i].line}|${edgeText(graph.edges[i]) ?? ''}`
      for (const i of edges) if (!kinds.includes(read(i))) kinds.push(read(i))
      kinds.sort((a, b) => Number(a !== 'solid|') - Number(b !== 'solid|'))
      if (kinds.length < 2) return
      const slots = [0, -1, 1].filter((d) => d + half(sizes.boxH[v]) >= 1 && d + half(sizes.boxH[v]) <= rows)
      for (const i of edges) {
        const slot = kinds.indexOf(read(i))
        if (slot < slots.length) out.set(i, slots[slot])
      }
    })
    return out
  }
  const entryOffset = rowOffsets((e, v) => e.to === v && ranks[e.from] < ranks[v])
  const exitRow = (i: number): number => {
    const p = ends[i][0]
    return p === null ? centers[graph.edges[i].from] : boxTop(graph.edges[i].from) + p.box.cy
  }
  const entryRow = (i: number): number => {
    const p = ends[i][1]
    return p === null ? centers[graph.edges[i].to] + (entryOffset.get(i) ?? 0) : boxTop(graph.edges[i].to) + p.box.cy
  }
  byRank.forEach((row, r) => {
    if (layered.layers[r].length !== row.length) return
    const adjacent = (e: Edge): boolean => e.from !== e.to && ranks[e.to] === ranks[e.from] + 1
    const crowded = (i: number): boolean =>
      graph.edges.some((o, k) => adjacent(o) && o.from === graph.edges[i].from && exitRow(k) === exitRow(i) && entryRow(k) !== entryRow(i)) &&
      graph.edges.some((o, k) => adjacent(o) && o.from !== graph.edges[i].from && o.to === graph.edges[i].to && entryRow(k) === entryRow(i))
    let push = 0
    for (const v of [...row].sort((a, b) => centers[a] - centers[b])) {
      centers[v] += push
      const legs = graph.edges.flatMap((e, i) => (e.from === v && e.label !== null && adjacent(e) && crowded(i) ? [exitRow(i) - entryRow(i)] : []))
      const short = Math.min(3, ...legs.filter((d) => d > 0))
      centers[v] += 3 - short
      push += 3 - short
    }
  })
  const stubRows = new Set<number>()
  for (const e of graph.edges) {
    if (e.from === e.to || ranks[e.to] >= ranks[e.from]) continue
    stubRows.add(boxTop(e.to) - 1)
  }
  const edgeStraight = new Array<boolean>(graph.edges.length).fill(false)
  const jogLate = new Array<boolean>(graph.edges.length).fill(false)
  const clearRow = (e: Edge, row: number): boolean =>
    !stubRows.has(row) &&
    graph.nodes.every(
      (_, j) =>
        ranks[j] <= ranks[e.from] ||
        ranks[j] >= ranks[e.to] ||
        row < sat(centers[j], mid(sizes.boxH[j])) ||
        row > sat(centers[j], mid(sizes.boxH[j])) + sizes.boxH[j] - 1 + (loops.has(j) ? 2 : 0),
    )
  graph.edges.forEach((e, i) => {
    if (!isSkip(e)) return
    if (clearRow(e, entryRow(i))) edgeStraight[i] = true
    else if (clearRow(e, exitRow(i))) edgeStraight[i] = jogLate[i] = true
  })
  const portTop = (i: number): boolean => {
    const e = graph.edges[i]
    const open = (j: number, up: boolean): boolean => byRank[ranks[j]].every((k) => k === j || (up ? centers[k] > centers[j] : centers[k] < centers[j]))
    const [up, down] = [open(e.from, true) && open(e.to, true), open(e.from, false) && open(e.to, false)]
    return ranks[e.to] < ranks[e.from] ? up || !down : !down && up
  }
  ends = resolve((i) => {
    const e = graph.edges[i]
    if (e.from === e.to) return null
    if (ranks[e.to] === ranks[e.from] + 1 || edgeStraight[i]) return ['right', 'left']
    return portTop(i) ? ['top', 'top'] : ['bottom', 'bottom']
  })
  const biclique = bicliqueKeys(graph, ranks)
  const bundleOf = (i: number): string | undefined =>
    ends[i][0] !== null && ends[i][1] !== null ? `${graph.edges[i].from}>${graph.edges[i].to}` : biclique.get(i)
  const entryY = graph.edges.map((_, i) => (edgeStraight[i] ? entryRow(i) : -1))
  const jogs = chainJogs(graph, ranks, layered, centers, (e, i) =>
    entryY[i] === -1 ? null : { exit: exitRow(i), entry: entryY[i], band: jogLate[i] ? ranks[e.to] - 1 : undefined },
  )
  const jogTrack = new Map<ChainJog, number>()

  const bandLabel = new Array<number>(maxRank + 1).fill(0)

  const edgeBus = new Array<number>(graph.edges.length).fill(0)
  const busTracks = new Array<number>(maxRank + 1).fill(0)
  for (let r = 0; r < maxRank; r++) {
    const spans = busSpans(graph, ranks, centers, r, true, entryRow, exitRow, bundleOf)
    const bandJogs = jogs.filter((j) => j.band === r)
    spans.push(...bandJogs)
    if (spans.length === 0) continue
    const { assigned, count } = assignTracks(spans)
    for (const [idx, slot] of assigned) edgeBus[idx] = slot
    for (const j of bandJogs) jogTrack.set(j, edgeBus[j.edge])
    busTracks[r] = count * 2 - 1
  }
  const banded = (k: number): boolean => {
    const o = graph.edges[k]
    return o.from !== o.to && (ranks[o.to] === ranks[o.from] + 1 || edgeStraight[k])
  }
  const sharesEnd = (i: number, end: 'from' | 'to', named: boolean): boolean =>
    graph.edges.some(
      (o, k) =>
        k !== i &&
        banded(k) &&
        (!named || o.label !== null) &&
        o[end] === graph.edges[i][end] &&
        (end === 'from' ? exitRow(k) === exitRow(i) : entryRow(k) === entryRow(i)) &&
        (o.from !== graph.edges[i].from || o.to !== graph.edges[i].to || exitRow(k) !== exitRow(i) || entryRow(k) !== entryRow(i)),
    )
  const labelAtArrival = (i: number): boolean =>
    graph.edges[i].label !== null &&
    ((sharesEnd(i, 'from', false) && !sharesEnd(i, 'to', false)) || (sharesEnd(i, 'from', true) && !sharesEnd(i, 'to', true)))
  const labelOnLeg = (i: number): boolean =>
    sharesEnd(i, 'from', false) && sharesEnd(i, 'to', false) && bundleOf(i) === undefined && Math.abs(exitRow(i) - entryRow(i)) >= 2
  for (let r = 0; r < maxRank; r++) {
    const inBand = graph.edges.flatMap((e, i) => (e.from !== e.to && ranks[e.from] === r && ranks[e.to] === r + 1 && exitRow(i) !== entryRow(i) ? [i] : []))
    const room = (i: number): number => {
      const e = graph.edges[i]
      if (e.label === null || !labelOnLeg(i)) return 0
      const row = exitRow(i) + (entryRow(i) < exitRow(i) ? -2 : 2)
      const walled = inBand.some((k) => edgeBus[k] > edgeBus[i] && Math.min(exitRow(k), entryRow(k)) <= row && row <= Math.max(exitRow(k), entryRow(k)))
      return walled ? Math.ceil((labelCols(e.label, sizes.maxLabel) + 1) / 2) : 0
    }
    const extra = new Map<number, number>()
    for (const i of inBand) extra.set(edgeBus[i], Math.max(extra.get(edgeBus[i]) ?? 0, room(i)))
    let shift = 0
    const moved = new Map<number, number>()
    for (const slot of [...extra.keys()].sort((a, b) => a - b)) {
      moved.set(slot, slot + shift)
      shift += extra.get(slot) as number
    }
    if (shift === 0) continue
    for (const i of inBand) edgeBus[i] = moved.get(edgeBus[i]) as number
    for (const j of jogs) if (j.band === r) jogTrack.set(j, moved.get(jogTrack.get(j) as number) ?? (jogTrack.get(j) as number) + shift)
    busTracks[r] += 2 * shift
  }
  graph.edges.forEach((e, i) => {
    if (e.from === e.to) return
    if (ranks[e.to] !== ranks[e.from] + 1 && !edgeStraight[i]) return
    const past = exitRow(i) !== entryRow(i) || bundleOf(i) !== undefined
    const clearance = past || busTracks[ranks[e.from]] > 0 ? busTracks[ranks[e.from]] : 2 * edgeBus[i]
    const verb = e.label === null ? 0 : labelCols(e.label, sizes.maxLabel) + clearance
    bandLabel[ranks[e.from]] = Math.max(bandLabel[ranks[e.from]], verb)
  })

  const top = (i: number): number => sat(centers[i], mid(sizes.boxH[i]))
  const rowsMeet = (i: number, lo: number, hi: number): boolean => top(i) <= hi && lo < top(i) + sizes.boxH[i]
  const goesAround = (i: number): boolean => {
    const e = graph.edges[i]
    return e.from !== e.to && ranks[e.to] !== ranks[e.from] + 1 && !edgeStraight[i]
  }
  const bandRows = (i: number, r: number): [number, number] | null => {
    const e = graph.edges[i]
    if (e.from === e.to || goesAround(i) || ranks[e.from] > r || ranks[e.to] <= r) return null
    const [entry, exit] = [entryRow(i), exitRow(i)]
    const jogAt = jogLate[i] ? ranks[e.to] - 1 : ranks[e.from]
    if (r === jogAt) return [Math.min(exit, entry), Math.max(exit, entry)]
    return jogLate[i] ? [exit, exit] : [entry, entry]
  }
  const overhangs = (i: number): boolean => {
    const r = ranks[i]
    if (r === maxRank || extras[i].kind === 'frame') return false
    if (graph.edges.some((e, k) => e.from === i || (e.to === i && goesAround(k)))) return false
    if (graph.edges.some((e, k) => goesAround(k) && [e.from, e.to].some((v) => ranks[v] === r || ranks[v] === r + 1)))
      return false
    const lo = top(i)
    const hi = lo + sizes.boxH[i] - 1
    const next = layered.layers[r + 1]
    if (next.some((v) => (v < graph.nodes.length ? rowsMeet(v, lo, hi) : lo <= centers[v] && centers[v] <= hi))) return false
    return graph.edges.every((_, k) => {
      const rows = bandRows(k, r)
      return rows === null || rows[1] < lo || hi < rows[0]
    })
  }
  const overhang = new Set(graph.nodes.flatMap((_, i) => (overhangs(i) ? [i] : [])))
  const rankX = new Array<number>(maxRank + 1).fill(0)
  const isBack = (i: number): boolean => ranks[graph.edges[i].to] < ranks[graph.edges[i].from]
  const clear = (j: number, up: boolean): boolean => {
    const beside = (k: number): boolean => (up ? centers[k] > centers[j] : centers[k] < centers[j])
    return (
      byRank[ranks[j]].every((k) => k === j || beside(k)) &&
      [...overhang].every(
        (k) => ranks[k] !== ranks[j] - 1 || rankX[ranks[k]] + sizes.boxW[k] <= rankX[ranks[j]] + half(sizes.boxW[j]) || beside(k),
      )
    )
  }
  const sides = (i: number): [boolean, boolean] => {
    const { from, to } = graph.edges[i]
    return [clear(from, true) && clear(to, true), clear(from, false) && clear(to, false)]
  }
  const flipped = new Set<number>()
  const onTop = (i: number): boolean => {
    if (ends[i].some((p) => p !== null)) return portTop(i)
    const [up, down] = sides(i)
    return (isBack(i) ? up || !down : !down && up) !== flipped.has(i)
  }
  {
    const around = graph.edges.map((_, i) => i).filter(goesAround)
    const span = (i: number): [number, number] => {
      const [a, b] = [ranks[graph.edges[i].from], ranks[graph.edges[i].to]]
      return [Math.min(a, b), Math.max(a, b)]
    }
    const interleave = (i: number, k: number): boolean => {
      const [[a, b], [c, d]] = [span(i), span(k)]
      return (a < c && c < b && b < d) || (c < a && a < d && d < b)
    }
    const clashes = (i: number, top: boolean): number => around.filter((k) => k !== i && onTop(k) === top && interleave(i, k)).length
    for (const i of split ? around : []) {
      if (!sides(i).every(Boolean)) continue
      if (clashes(i, !onTop(i)) < clashes(i, onTop(i))) flipped.add(i)
    }
  }
  const bandLegs = new Array<number>(maxRank + 2).fill(0)
  const legSlot = new Map<string, number>()
  const takeLeg = (band: number, key: string): number => {
    const slot = legSlot.get(`${band}:${key}`) ?? bandLegs[band + 1]++
    legSlot.set(`${band}:${key}`, slot)
    return slot
  }
  const stackedW = (j: number, up: boolean): number =>
    Math.max(-1, ...byRank[ranks[j]].filter((k) => k !== j && (up ? centers[k] < centers[j] : centers[k] > centers[j])).map((k) => sizes.boxW[k]))
  const legOut = new Array<number>(graph.edges.length).fill(-1)
  const legIn = new Array<number>(graph.edges.length).fill(-1)
  graph.edges.forEach((e, i) => {
    if (!goesAround(i)) return
    const up = onTop(i)
    if (ends[i][0] === null && half(sizes.boxW[e.from]) < stackedW(e.from, up)) legOut[i] = takeLeg(ranks[e.from], `o${e.from}`)
    const over = stackedW(e.to, up)
    if (ends[i][1] === null && over >= 0 && sizes.boxW[e.to] - 2 < over + 1) legIn[i] = takeLeg(ranks[e.to] - 1, `i${e.to}`)
  })
  const legOffset = (band: number, slot: number): number => (busTracks[band] === 0 ? 1 : busTracks[band] + 2) + 2 * slot
  const legsEnd = (band: number): number => (bandLegs[band + 1] === 0 ? 0 : legOffset(band, bandLegs[band + 1] - 1))
  rankX[0] = 2 * bandLegs[0]
  for (;;) {
    byRank.forEach((row, r) => {
      const kept = row.filter((i) => !overhang.has(i))
      colW[r] = kept.length === 0 ? 0 : Math.max(...kept.map(colOf))
    })
    for (let r = 1; r <= maxRank; r++) {
      const legRoom = Math.max(0, legsEnd(r - 1) - busTracks[r - 1])
      const gap = Math.max(GAP_X + 1, bandLabel[r - 1] + 3 + legRoom, busTracks[r - 1] + 3, legsEnd(r - 1) + 2)
      rankX[r] = rankX[r - 1] + colW[r - 1] + gap
    }
    const tooFar = [...overhang].filter(
      (i) =>
        sizes.boxW[i] <= colW[ranks[i]] ||
        (ranks[i] + 2 <= maxRank && rankX[ranks[i]] + sizes.boxW[i] >= rankX[ranks[i] + 2]),
    )
    if (tooFar.length === 0) break
    for (const i of tooFar) overhang.delete(i)
  }
  const canvasW = Math.max(
    rankX[maxRank] + colW[maxRank],
    rankX[maxRank] + colW[maxRank] + (bandLegs[maxRank + 1] === 0 ? 0 : legsEnd(maxRank) + 1),
    ...[...overhang].map((i) => rankX[ranks[i]] + sizes.boxW[i]),
  )
  const bandEnd = Array.from({ length: maxRank + 1 }, (_, r) => rankX[r] + colW[r])
  const skipRoute = skipRoutes(graph, jogs, (j) => bandEnd[j.band] + 1 + (jogTrack.get(j) ?? 0))

  let diagramH = 1
  for (let v = graph.nodes.length; v < centers.length; v++) diagramH = Math.max(diagramH, centers[v] + 1)
  byRank.forEach((row, r) => {
    for (const idx of row) {
      const w = sizes.boxW[idx]
      const h = sizes.boxH[idx]
      const cy = centers[idx]
      const y = sat(cy, mid(h))
      const x = rankX[r]
      placed[idx] = { x, y, w, h, cx: x + half(w), cy: y + mid(h), rank: r }
      diagramH = Math.max(diagramH, y + h + (loops.has(idx) ? 2 : 0))
    }
  })

  const endsOf = (i: number): [Placed, Placed] => {
    const e = graph.edges[i]
    const [pf, pt] = ends[i]
    return [
      pf === null ? placed[e.from] : portAt(pf, placed[e.from]),
      pt === null ? placed[e.to] : portAt(pt, placed[e.to]),
    ]
  }
  const edgeLane = new Array<number>(graph.edges.length).fill(0)
  const legCol = (band: number, slot: number): number =>
    band < 0 ? rankX[0] - 2 - 2 * slot : bandEnd[band] + legOffset(band, slot)
  const outCol = (i: number): number | undefined => (legOut[i] < 0 ? undefined : legCol(ranks[graph.edges[i].from], legOut[i]))
  const inCol = (i: number): number | undefined => (legIn[i] < 0 ? undefined : legCol(ranks[graph.edges[i].to] - 1, legIn[i]))
  const lanes = laneSpans(graph, ranks, endsOf).filter((s) => !edgeStraight[s.edge])
  for (const s of lanes) {
    s.up = [outCol(s.edge) ?? s.up[0], inCol(s.edge) ?? s.up[1]]
    s.start = Math.min(...s.up)
    s.end = Math.max(...s.up)
  }
  const weak = transitiveEdges(graph)
  const above = packTracks(lanes.filter((s) => onTop(s.edge)), weak)
  const below = packTracks(lanes.filter((s) => !onTop(s.edge)), weak)
  const topH = above.count === 0 ? 0 : above.count + 1
  for (const [idx, slot] of above.assigned) edgeLane[idx] = above.count - 1 - slot
  for (const [idx, slot] of below.assigned) edgeLane[idx] = slot
  const canvasH = topH + diagramH + (below.count === 0 ? 0 : 1 + below.count)
  const laneBase = topH + diagramH + 1
  for (const p of placed) {
    p.y += topH
    p.cy += topH
  }
  for (const js of skipRoute) for (const j of js) j.at += topH

  const laned = new Set(lanes.map((s) => s.edge))
  const pastTitle = (i: number, end: 0 | 1, box: Placed): number => {
    const node = end === 0 ? graph.edges[i].from : graph.edges[i].to
    const past = box.x + sizes.titleW[node] + 1
    return ends[i][end] === null && onTop(i) && sizes.titleW[node] > 0 && past < box.x + box.w - 1 ? past : 0
  }
  const laneEntry = (i: number, from: Placed, to: Placed): number => {
    const leaving = graph.edges.flatMap((o, k) => (k !== i && o.from === graph.edges[i].to && laned.has(k) && onTop(k) === onTop(i) ? [k] : []))
    const toward = from.cx < to.cx ? -1 : 1
    const nearer = (k: number): boolean => (onTop(i) ? edgeLane[k] > edgeLane[i] : edgeLane[k] < edgeLane[i])
    const under = leaving.some((k) => Math.sign(placed[graph.edges[k].to].cx - to.cx) === toward && nearer(k))
    const want = leaving.length > 0 ? Math.max(to.x + 1, Math.min(to.x + to.w - 2, to.cx + 2 * (under ? -toward : toward))) : to.cx
    const blocked = (col: number): boolean =>
      col < pastTitle(i, 1, to) ||
      placed.some(
        (b, k) =>
          k !== graph.edges[i].to &&
          k < graph.nodes.length &&
          col >= b.x - 1 &&
          col <= b.x + b.w &&
          (onTop(i) ? b.y + b.h <= to.y : b.y >= to.y + to.h),
      )
    if (!blocked(want)) return want
    for (let d = 1; d < to.w; d++) {
      for (const col of [want - d, want + d]) {
        if (col > to.x && col < to.x + to.w - 1 && !blocked(col)) return col
      }
    }
    return want
  }
  const routes = graph.edges.map((edge, i): Route => {
    const max = sizes.maxLabel
    if (edge.from === edge.to) return selfRoute(placed[edge.from], edge, max, 'below')
    const [from, to] = endsOf(i)
    const through = ends[i].flatMap((p, k) => (p === null ? [] : portAt(p, placed[k === 0 ? edge.from : edge.to]).through))
    const route =
      to.rank === from.rank + 1
        ? forwardRouteLr(
            from,
            to,
            edge,
            bandEnd[from.rank] + 1 + 2 * edgeBus[i],
            max,
            bundleOf(i) !== undefined,
            to.cy + (ends[i][1] === null ? (entryOffset.get(i) ?? 0) : 0),
            labelAtArrival(i),
            busTracks[from.rank] > 0 || legsEnd(from.rank) > 0
              ? [bandEnd[from.rank] + 1, bandEnd[from.rank] + Math.max(busTracks[from.rank], legsEnd(from.rank))]
              : null,
            labelOnLeg(i),
          )
        : to.rank > from.rank && edgeStraight[i]
          ? skipRouteLr(
              from,
              to,
              edge,
              skipRoute[i],
              max,
              jogLate[i] ? bandEnd[from.rank] + Math.max(busTracks[from.rank], legsEnd(from.rank)) + 2 : null,
            )
          : laneRoute(
              { ...from, cx: Math.max(from.cx, pastTitle(i, 0, from)) },
              to,
              edge,
              onTop(i) ? edgeLane[i] : laneBase + edgeLane[i],
              max,
              onTop(i),
              laneEntry(i, from, to),
              outCol(i),
              inCol(i),
            )
    return through.length === 0 ? route : { ...route, through: [...(route.through ?? []), ...through] }
  })
  return { canvasW, canvasH, routes }
}

export interface Layout {
  w: number
  h: number
  placed: Placed[]
  routes: Route[]
  labels: string[][]
}

export function layout(graph: Graph, extras: NodeExtra[], limits: Limits, variant = 0, split = false): Layout | null {
  const n = graph.nodes.length
  if (n === 0) return null

  for (const e of graph.edges) {
    if (e.cardFrom === undefined && e.cardTo === undefined) continue
    e.label = edgeText(e)
    e.cardFrom = undefined
    e.cardTo = undefined
  }

  const firstOf = new Map<string, number>()
  graph.edges.forEach((e, i) => {
    const key = `${e.from}>${e.to}|${e.fromAnchor?.node}>${e.toAnchor?.node}`
    const first = firstOf.get(key)
    if (first === undefined) {
      firstOf.set(key, i)
      return
    }
    if (e.label !== null) {
      const head = graph.edges[first].label
      graph.edges[first].label = head === null ? e.label : `${head} / ${e.label}`
      e.label = null
    }
  })

  const ranks = computeRanks(graph)
  const maxRank = Math.max(...ranks, 0)

  const byRank: number[][] = Array.from({ length: maxRank + 1 }, () => [])
  for (let idx = 0; idx < ranks.length; idx++) byRank[ranks[idx]].push(idx)
  const vertical = graph.dir === 'down' || graph.dir === 'up'
  const anchorOrder = (v: number): { peer: number; at: number } | null => {
    const touching = graph.edges.filter((e) => e.from === v || e.to === v).filter((e) => e.from !== e.to)
    const ins = touching.filter((e) => e.to === v)
    const edges = ins.length > 0 ? ins : touching
    if (edges.length === 0 || (ins.length > 0 && ins.length !== touching.length)) return null
    const peer = ins.length > 0 ? edges[0].from : edges[0].to
    const anchors = edges.map((e) => (ins.length > 0 ? e.fromAnchor : e.toAnchor))
    if (anchors.some((a) => a === undefined) || edges.some((e) => (ins.length > 0 ? e.from : e.to) !== peer)) return null
    const at = anchors.map((a) => (vertical ? a!.x + a!.w / 2 : a!.y + a!.h / 2))
    return { peer, at: at.reduce((s, c) => s + c, 0) / at.length }
  }
  for (const row of byRank) {
    const key = row.map((v) => ({ v, ...(anchorOrder(v) ?? { peer: null, at: null }) }))
    key.sort((p, q) => (p.at === null || q.at === null || p.peer !== q.peer ? 0 : p.at - q.at))
    key.forEach((k, i) => {
      row[i] = k.v
    })
  }
  const interior = (): boolean => vertical
  const inLane = new Array<boolean>(graph.nodes.length).fill(false)
  for (const e of graph.edges) {
    if (e.from !== e.to && ranks[e.to] < ranks[e.from] && !vertical) {
      inLane[e.from] = true
      inLane[e.to] = true
    }
  }
  const layered = orderRanks(byRank, graph.edges, ranks, interior, inLane, variant)

  const wrapped = graph.nodes.map((node) => wrapLabel(node.label, limits.wrap, limits.lines))
  const widest = (lines: string[]): number =>
    Math.max(1, lines.length === 0 ? 1 : Math.max(...lines.map(stringWidth)))

  const topPorts = graph.nodes.map(
    (_, i) =>
      graph.edges.filter((e) =>
        e.from === e.to
          ? false
          : vertical
            ? e.from === i && ranks[e.to] <= ranks[e.from]
            : ranks[e.to] !== ranks[e.from] + 1 && (e.from === i || e.to === i),
      ).length,
  )
  const boxW = extras.map((extra, i) => {
    if (extra.kind === 'frame') {
      const reserve = topPorts[i] > 0 ? topPorts[i] + 1 : 0
      if (reserve > 0) {
        graph.nodes[i].label = fitLabel(graph.nodes[i].label, Math.max(limits.wrap, extra.sub.w - reserve))
      }
      return Math.max(extra.sub.w + 4, stringWidth(graph.nodes[i].label) + 4 + reserve)
    }
    if (extra.kind === 'compartments') return widest(extra.sections.flat()) + 2 * PAD + 2
    return widest(wrapped[i]) + 2 * PAD + 2
  })
  const boxH = extras.map((extra, i) => {
    if (extra.kind === 'frame') return extra.sub.h + 2
    if (extra.kind === 'compartments') {
      const filled = extra.sections.filter((s) => s.length > 0).length
      return extra.sections.reduce((s, sec) => s + sec.length, 0) + sat(filled, 1) + 2
    }
    return wrapped[i].length + 2
  })

  const selfLabelW = new Array<number>(n).fill(0)
  for (const e of graph.edges) {
    if (e.from !== e.to) continue
    boxW[e.from] = Math.max(boxW[e.from], 7)
    const text = edgeText(e)
    if (text !== null) {
      selfLabelW[e.from] = Math.max(selfLabelW[e.from], labelCols(text, limits.label))
    }
  }

  const lanes = new Array<number>(n).fill(0)
  for (const e of graph.edges) {
    if (e.from === e.to || (vertical ? ranks[e.to] > ranks[e.from] : ranks[e.to] === ranks[e.from] + 1)) continue
    for (const v of [e.from, e.to]) lanes[v]++
  }
  lanes.forEach((count, v) => {
    if (count >= (vertical ? 1 : 2)) boxW[v] = Math.max(boxW[v], 7)
  })

  if (vertical) {
    const reads = (e: Edge): string => `${e.line}|${e.headTo}|${edgeText(e)}`
    graph.nodes.forEach((_, j) => {
      const texts = new Set<string>()
      let need = 1
      graph.edges.forEach((e, i) => {
        if (e.to !== j || e.from === j || ranks[e.from] >= ranks[j] || texts.has(reads(e))) return
        if (graph.edges.some((o, k) => k < i && o.from === e.from && o.to === e.to)) return
        texts.add(reads(e))
        const text = ranks[j] - ranks[e.from] > 1 ? null : edgeText(e)
        need += 2 + (text === null ? 0 : labelCols(text, limits.label) + 1)
      })
      if (texts.size > 1) boxW[j] = Math.max(boxW[j], need + 1, 4 * texts.size - 1)
    })
  }

  const sizes: NodeSizes = {
    boxW,
    boxH,
    layW: boxW.map((w, i) => w + (selfLabelW[i] > 0 && !vertical ? 2 * (selfLabelW[i] + 4) : 0)),
    layH: boxH,
    selfLabelW,
    titleW: extras.map((extra, i) =>
      extra.kind === 'frame' && graph.nodes[i].label !== ''
        ? stringWidth(fitLabel(graph.nodes[i].label, sat(boxW[i], 4))) + 2
        : 0,
    ),
    maxLabel: limits.label,
    padTrunks:
      limits.wrap >= DEFAULT_LIMITS.wrap && !limits.collapse && graph.edges.every((e) => ranks[e.to] > ranks[e.from]),
  }

  const placed: Placed[] = Array.from({ length: n }, () => ({
    x: 0,
    y: 0,
    w: 0,
    h: 0,
    cx: 0,
    cy: 0,
    rank: 0,
  }))

  const plan = vertical
    ? placeTd(ranks, maxRank, byRank, layered, sizes, graph, placed, extras, split)
    : placeLr(ranks, maxRank, byRank, layered, sizes, graph, placed, extras, split)

  if (plan.canvasW * plan.canvasH > MAX_CANVAS_CELLS) return null
  return { w: plan.canvasW, h: plan.canvasH, placed, routes: plan.routes, labels: wrapped }
}

type Jog = { bus: number; at: number }
type LabelAt = { row: number; x: number } | null

const fitted = (labels: Route['labels'], max: number): Route['labels'] =>
  labels.map((l) => ({ ...l, text: fitLabel(l.text, max) }))

function selfRoute(p: Placed, edge: Edge, max: number, hook: Hook): Route {
  const text = edgeText(edge)
  if (text === null) return { points: [], labels: [], hook }
  const label = fitLabel(text, max)
  const at =
    hook === 'right'
      ? { row: p.cy, x: p.x + p.w + 3 }
      : hook === 'left'
        ? { row: p.cy, x: p.x - 3 - stringWidth(label) }
        : { row: p.y + p.h, x: p.x + p.w }
  return { points: [], labels: [{ text: label, ...at }], hook }
}

function jogPoints(start: [number, number], jogs: Jog[], vertical: boolean): [number, number][] {
  const points: [number, number][] = [start]
  let [x, y] = start
  for (const { bus, at } of jogs) {
    if (vertical) points.push([x, bus], [at, bus])
    else points.push([bus, y], [bus, at])
    ;[x, y] = vertical ? [at, bus] : [bus, at]
  }
  return points
}

function forwardRoute(
  from: Placed,
  to: Placed,
  edge: Edge,
  bus: number,
  entryX: number,
  labelLeft: boolean,
  max: number,
): Route {
  const tx = entryX === -1 ? to.cx : entryX
  const bx = Math.abs(from.cx - tx) <= 1 ? tx : from.cx
  const by = from.y + from.h - 1
  const headRow = to.y - 1
  const points: [number, number][] =
    bx === tx
      ? [
          [bx, by],
          [tx, headRow],
        ]
      : [
          [bx, by],
          [bx, bus],
          [tx, bus],
          [tx, headRow],
        ]
  const labels: Route['labels'] = []
  if (edge.label !== null) labels.push({ text: edge.label, row: headRow, x: labelStart(tx, edge.label, labelLeft, max) })
  return { points, labels: fitted(labels, max) }
}

function chainLabel(
  edge: Edge,
  headRow: number,
  entryX: number,
  labelLeft: boolean,
  labelAt: LabelAt,
  max: number,
): Route['labels'] {
  const text = edgeText(edge)
  if (text === null) return []
  const at = labelAt ?? { row: headRow, x: labelStart(entryX, text, labelLeft, max) }
  return [{ text: fitLabel(text, max), ...at }]
}

function backChainRoute(
  from: Placed,
  to: Placed,
  edge: Edge,
  exitX: number,
  entryX: number,
  jogs: Jog[],
  labelLeft: boolean,
  labelAt: LabelAt,
  max: number,
  side = 0,
  exitSide = 0,
): Route {
  const points =
    exitSide === 0
      ? jogPoints([exitX, from.y], jogs, true)
      : [[exitSide < 0 ? from.x : from.x + from.w - 1, from.cy] as [number, number], ...jogPoints([exitX, from.cy], jogs, true)]
  if (side !== 0) return sideLeg(points, to, edge, entryX, side, labelAt, max)
  const headRow = to.y + to.h
  points.push([entryX, headRow])
  return { points, labels: chainLabel(edge, headRow, entryX, labelLeft, labelAt, max) }
}

function sideLeg(points: [number, number][], to: Placed, edge: Edge, entryX: number, side: number, labelAt: LabelAt, max: number): Route {
  const head = side < 0 ? to.x - 1 : to.x + to.w
  points.push([entryX, to.cy], [head, to.cy])
  const text = edgeText(edge)
  if (labelAt !== null) return { points, labels: fitted([{ text: text ?? '', row: labelAt.row, x: labelAt.x }], max) }
  const laneLabel =
    text === null ? undefined : { text: ` ${fitLabel(text, max)} `, y: to.cy, lo: Math.min(entryX, head), hi: Math.max(entryX, head) }
  return { points, labels: [], laneLabel }
}

function chainRoute(
  from: Placed,
  to: Placed,
  edge: Edge,
  entryX: number,
  jogs: Jog[],
  labelLeft: boolean,
  labelAt: LabelAt,
  max: number,
  side = 0,
): Route {
  const points = jogPoints([from.cx, from.y + from.h - 1], jogs, true)
  if (side !== 0) return sideLeg(points, to, edge, entryX, side, labelAt, max)
  const headRow = to.y - 1
  points.push([entryX, headRow])
  return { points, labels: chainLabel(edge, headRow, entryX, labelLeft, labelAt, max) }
}

function forwardRouteLr(
  from: Placed,
  to: Placed,
  edge: Edge,
  bus: number,
  max: number,
  bundled = false,
  entry = to.cy,
  atArrival = false,
  band: [number, number] | null = null,
  onLeg = false,
): Route {
  const rx = from.x + from.w - 1
  const ry = from.cy
  const ly = entry
  const headCol = to.x - 1
  const points: [number, number][] =
    ry === ly && !bundled
      ? [
          [rx, ry],
          [headCol, ly],
        ]
      : [
          [rx, ry],
          [bus, ry],
          [bus, ly],
          [headCol, ly],
        ]
  const labels: Route['labels'] = []
  if (edge.label !== null) {
    const straight = ry === ly && !bundled
    const fits = band === null || (straight && rx + 2 > band[1]) || rx + 2 + labelCols(edge.label, max) < band[0]
    const x = band !== null && (atArrival || !fits) ? band[1] + 2 : rx + 2
    const w = labelCols(edge.label, max)
    const down = ly > ry
    const onLegRow = (row: number, near: number): number => ((row - ry) * (row - ly) < 0 ? row : near)
    const [byTarget, bySource] = down
      ? [onLegRow(to.y - 1, ly - 2), onLegRow(from.y + from.h, ry + 2)]
      : [onLegRow(to.y + to.h, ly + 2), onLegRow(from.y - 1, ry - 2)]
    const beside = ry !== ly && !bundled && (onLeg || (!atArrival && !fits))
    const alts = [
      { row: bySource, x: bus + 2 },
      { row: byTarget, x: bus + 2 },
      { row: bySource, x: bus - 1 - w },
      { row: byTarget, x: bus - 1 - w },
    ].filter((a) => (a.row - ry) * (a.row - ly) < 0)
    labels.push({ text: edge.label, row: sat(atArrival ? ly : ry, 1), x, alts: beside ? alts : undefined })
  }
  const route: Route = { points, labels: fitted(labels, max) }
  if (bundled) route.through = [[bus, ry, 'j'], [bus, ly, 'j']]
  return route
}

function skipRouteLr(from: Placed, to: Placed, edge: Edge, jogs: Jog[], max: number, ownRun: number | null): Route {
  const rx = from.x + from.w - 1
  const ry = from.cy
  const points = jogPoints([rx, ry], jogs, false)
  points.push([to.x - 1, to.cy])
  const text = edgeText(edge)
  const labels: Route['labels'] = []
  if (text !== null && ownRun !== null) labels.push({ text, row: sat(ry, 1), x: ownRun })
  else if (text !== null) labels.push({ text, row: sat(jogs[0]?.at ?? to.cy, 1), x: (jogs[0]?.bus ?? rx) + 1 })
  return { points, labels: fitted(labels, max) }
}

function laneRoute(
  from: Placed,
  to: Placed,
  edge: Edge,
  laneY: number,
  max: number,
  top: boolean,
  entry: number,
  outCol?: number,
  inCol?: number,
): Route {
  const sx = outCol ?? from.cx
  const tx = inCol ?? entry
  const points: [number, number][] = [
    ...(outCol === undefined ? [] : [[from.x + from.w - 1, from.cy] as [number, number]]),
    [sx, outCol === undefined ? (top ? from.y : from.y + from.h - 1) : from.cy],
    [sx, laneY],
    [tx, laneY],
    [tx, inCol === undefined ? (top ? to.y - 1 : to.y + to.h) : to.cy],
    ...(inCol === undefined ? [] : [[to.x - 1, to.cy] as [number, number]]),
  ]
  const text = edgeText(edge)
  const laneLabel =
    text === null
      ? undefined
      : { text: ` ${fitLabel(text, max)} `, y: laneY, lo: Math.min(sx, tx), hi: Math.max(sx, tx) }
  return { points, labels: [], laneLabel }
}
