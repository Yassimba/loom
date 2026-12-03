/**
 * Painting a `Layout` onto a `Canvas`: boxes, frames, routes, labels. The
 * only module that both knows the layout geometry and draws glyphs.
 */

import {
  Canvas,
  CONT,
  D,
  drawText,
  drawTextOverEdges,
  L,
  R,
  STY_DOT,
  STY_SOLID,
  STY_THICK,
  U,
} from './canvas.ts'
import type { Edge, Graph, Head, Shape } from './graph.ts'
import { fitLabel } from './labels.ts'
import {
  edgeText,
  half,
  type Hook,
  type LaneLabel,
  type Layout,
  type NodeExtra,
  PAD,
  type Placed,
  type Route,
  sat,
} from './layout.ts'
import { measured, stringWidth } from './width.ts'

/**
 * Paint a layout onto a fresh canvas: boxes (plain, class compartments or
 * subgraph frames), then every route, then the labels across them.
 */
export function paint(graph: Graph, extras: NodeExtra[], lay: Layout): Canvas {
  const { placed, routes } = lay
  const canvas = new Canvas(lay.w, lay.h)
  for (let idx = 0; idx < graph.nodes.length; idx++) {
    const extra = extras[idx]
    canvas.curTag = graph.nodes[idx].classes?.join(' ')
    canvas.curHref = graph.nodes[idx].href
    // `BT` mirrors the finished canvas; multi-row content draws upside down so
    // the flip restores reading order (flipHorizontal's text runs, vertically).
    const mirrored = graph.dir === 'up'
    if (extra.kind === 'frame')
      drawFrame(canvas, placed[idx], graph.nodes[idx].label, extra.sub, mirrored)
    else if (extra.kind === 'compartments')
      drawClassBox(canvas, placed[idx], extra.sections, mirrored)
    else drawBox(canvas, placed[idx], lay.labels[idx], graph.nodes[idx].shape, mirrored)
  }
  canvas.curTag = undefined
  canvas.curHref = undefined

  graph.edges.forEach((edge, i) => {
    canvas.curStyle =
      edge.line === 'dotted' ? STY_DOT : edge.line === 'thick' ? STY_THICK : STY_SOLID
    const route = routes[i]
    canvas.curEdge = i
    if (route.points.length === 0) drawSelfLoop(canvas, placed[edge.from], edge, route.hook ?? 'right')
    else drawRoute(canvas, edge, route)
    for (const { text, row, x, alts } of route.labels) canvas.labels.push({ label: text, row, x, edge: i, alts })
  })
  canvas.curEdge = -1
  const inline = flushLabels(canvas)
  placeLaneLabels(canvas, [...routes.flatMap((r) => (r?.laneLabel === undefined ? [] : [r.laneLabel])), ...inline])

  canvas.finalizeMask()
  return canvas
}

/** Apply the direction flip a finished canvas needs for `BT` / `RL`. */
export function orient(canvas: Canvas, graph: Graph): Canvas {
  if (graph.dir === 'up') canvas.flipVertical()
  else if (graph.dir === 'left') canvas.flipHorizontal()
  return canvas
}


export function drawBox(
  canvas: Canvas,
  p: Placed,
  lines: string[],
  shape: Shape,
  mirrored = false,
): void {
  const { x, y, w, h } = p
  const right = x + w - 1
  const bottom = y + h - 1

  // A diamond is a double-line box — the terminal's nod to `A{...}`.
  const [tl, tr, bl, br] =
    shape === 'diamond'
      ? ['╔', '╗', '╚', '╝']
      : shape === 'round'
        ? ['╭', '╮', '╰', '╯']
        : ['┌', '┐', '└', '┘']
  canvas.set(x, y, tl, 'border')
  canvas.set(right, y, tr, 'border')
  canvas.set(x, bottom, bl, 'border')
  canvas.set(right, bottom, br, 'border')

  if (shape === 'diamond') {
    // Double lines have no direction bits; edges tee into them through the
    // mixed junctions (`╤` `╧` `╟` `╢`) that `finalizeMask` resolves.
    for (let cx = x + 1; cx < right; cx++) {
      canvas.set(cx, y, '═', 'border')
      canvas.set(cx, bottom, '═', 'border')
    }
    for (let cy = y + 1; cy < bottom; cy++) {
      canvas.set(x, cy, '║', 'border')
      canvas.set(right, cy, '║', 'border')
    }
  } else {
    // The perimeter is drawn as bits so edges can tee into it, but it is the
    // box outline, so it claims `border` rather than `edge`.
    for (let cx = x + 1; cx < right; cx++) {
      canvas.addBits(cx, y, L | R, 'border')
      canvas.addBits(cx, bottom, L | R, 'border')
    }
    for (let cy = y + 1; cy < bottom; cy++) {
      canvas.addBits(x, cy, U | D, 'border')
      canvas.addBits(right, cy, U | D, 'border')
    }
  }

  for (let cy = y; cy <= bottom; cy++) {
    for (let cx = x; cx <= right; cx++) {
      const i = canvas.idx(cx, cy)
      canvas.occupied[i] = 1
      if (canvas.curTag !== undefined) canvas.tag[i] = canvas.curTag
      if (canvas.curHref !== undefined) canvas.href[i] = canvas.curHref
    }
  }

  const inner = Math.max(1, sat(w, 2 * PAD + 2))
  const ordered = mirrored ? [...lines].reverse() : lines
  ordered.forEach((line, li) => {
    const text = fitLabel(line, inner)
    const textX = x + 1 + PAD + half(sat(inner, stringWidth(text)))
    drawText(canvas, text, textX, y + 1 + li, 'text')
  })
}

/** A class or ER box: sections separated by horizontal rules, title centred. */
function drawClassBox(canvas: Canvas, p: Placed, sections: string[][], mirrored = false): void {
  drawBox(canvas, p, [], 'rect')
  const inner = Math.max(1, sat(p.w, 2 * PAD + 2))
  const rows: ({ sep: true } | { sep?: undefined; text: string; center: boolean })[] = []
  sections.forEach((section, si) => {
    if (section.length === 0) return
    if (rows.length > 0) rows.push({ sep: true })
    for (const line of section) rows.push({ text: fitLabel(line, inner), center: si === 0 })
  })
  if (mirrored) rows.reverse()
  rows.forEach((r, ri) => {
    const row = p.y + 1 + ri
    if (r.sep) {
      canvas.set(p.x, row, '├', 'border')
      for (let x = p.x + 1; x < p.x + p.w - 1; x++) canvas.set(x, row, '─', 'border')
      canvas.set(p.x + p.w - 1, row, '┤', 'border')
    } else {
      const tx = r.center ? p.x + 1 + PAD + half(sat(inner, stringWidth(r.text))) : p.x + 1 + PAD
      drawTextOverEdges(canvas, r.text, tx, row, 'text')
    }
  })
}

/** A subgraph frame: a titled box with a finished sub-canvas centred inside. */
function drawFrame(canvas: Canvas, p: Placed, title: string, sub: Canvas, mirrored = false): void {
  drawBox(canvas, p, [], 'rect')
  // An unlabelled frame (a state `--` region) keeps its border unbroken.
  if (title !== '') {
    const t = fitLabel(title, sat(p.w, 4))
    // Mirrored: the bottom border becomes the top after the flip.
    drawTextOverEdges(canvas, ` ${t} `, p.x + 1, mirrored ? p.y + p.h - 1 : p.y, 'text')
  }
  // Padding between border and contents stays free for port stubs.
  for (let y = p.y + 1; y < p.y + p.h - 1; y++) {
    for (let x = p.x + 1; x < p.x + p.w - 1; x++) canvas.occupied[canvas.idx(x, y)] = 0
  }
  canvas.blit(sub, ...frameOrigin(p, sub))
}

/** Where a frame's sub-canvas is stamped: centred inside the border. */
export function frameOrigin(p: Placed, sub: Canvas): [number, number] {
  return [p.x + 1 + half(p.w - 2 - sub.w), p.y + 1 + half(p.h - 2 - sub.h)]
}

// ------------------------------------------------------------------- routing

function headGlyph(head: Head, arrow: string): string {
  switch (head) {
    case 'circle':
      return 'o'
    case 'cross':
      return '×'
    case 'diamondFill':
      return '◆'
    case 'diamondOpen':
      return '◇'
    case 'triangle':
      return { '▼': '▽', '▲': '△', '◄': '◁', '▶': '▷' }[arrow] ?? arrow
    default:
      return arrow
  }
}

/** Direction bit from one cell toward the next (they share a row or column). */
const toward = ([x0, y0]: [number, number], [x1, y1]: [number, number]): number =>
  x1 > x0 ? R : x1 < x0 ? L : y1 > y0 ? D : U

const ARROW: Record<number, string> = { [D]: '▼', [U]: '▲', [R]: '▶', [L]: '◄' }

/**
 * Paint a route: junction bits where it leaves the source border, a
 * segment per pair of corners, then the tail and head glyphs facing the
 * way the line leaves and arrives. A head of `none` just meets the box.
 */
function drawRoute(canvas: Canvas, edge: Edge, route: Route): void {
  const { points } = route
  const [sx, sy] = points[0]
  const [hx, hy] = points[points.length - 1]
  const leave = toward(points[0], points[1])
  const arrive = toward(points[points.length - 2], points[points.length - 1])
  canvas.junction(sx, sy, leave)
  // Frame borders a cross-frame route passes straight through.
  for (const [x, y, kind] of route.through ?? []) canvas.junction(x, y, kind === 'v' ? U | D : kind === 'h' ? L | R : 0)
  for (let k = 0; k + 1 < points.length; k++) {
    const [x0, y0] = points[k]
    const [x1, y1] = points[k + 1]
    if (x0 === x1) canvas.segV(x0, y0, y1)
    else canvas.segH(y0, x0, x1)
  }
  if (edge.headTo === 'none') canvas.addBits(hx, hy, toward(points[points.length - 1], points[points.length - 2]))
  else canvas.set(hx, hy, headGlyph(edge.headTo, ARROW[arrive]), 'edge')
  if (edge.headFrom !== 'none') {
    canvas.set(sx, sy, headGlyph(edge.headFrom, ARROW[toward(points[1], points[0])]), 'edge')
  }
}

/**
 * A self-edge. Top-down it hooks a bottom corner: out the side on the
 * centre row, down, and back into the corner, so the bottom's centre and
 * ports stay with the fan-out and returns. Left-to-right, where the sides
 * carry the flow, it is a stub below the box.
 */
function drawSelfLoop(canvas: Canvas, p: Placed, edge: Edge, hook: Hook): void {
  const bottom = p.y + p.h - 1
  const [v, h, tl, tr, bl, br] =
    edge.line === 'dotted'
      ? ['╎', '╌', '╭', '╮', '╰', '╯']
      : edge.line === 'thick'
        ? ['┃', '━', '┏', '┓', '┗', '┛']
        : ['│', '─', '╭', '╮', '╰', '╯']
  if (hook === 'below') {
    const exitX = p.cx + 1
    const retX = p.x + p.w - 2
    if (retX <= exitX || bottom + 2 >= canvas.h) return
    canvas.junction(exitX, bottom, D)
    canvas.set(exitX, bottom + 1, v, 'edge')
    canvas.set(exitX, bottom + 2, bl, 'edge')
    for (let x = exitX + 1; x < retX; x++) canvas.set(x, bottom + 2, h, 'edge')
    canvas.set(retX, bottom + 2, br, 'edge')
    canvas.set(retX, bottom + 1, headGlyph(edge.headTo, '▲'), 'edge')
    return
  }
  const dir = hook === 'right' ? 1 : -1
  const side = hook === 'right' ? p.x + p.w - 1 : p.x
  const outer = side + 2 * dir
  if (outer < 0 || outer >= canvas.w) return
  canvas.junction(side, p.cy, hook === 'right' ? R : L)
  canvas.set(side + dir, p.cy, h, 'edge')
  canvas.set(outer, p.cy, hook === 'right' ? tr : tl, 'edge')
  for (let y = p.cy + 1; y < bottom; y++) canvas.set(outer, y, v, 'edge')
  canvas.set(outer, bottom, hook === 'right' ? br : bl, 'edge')
  canvas.set(side + dir, bottom, headGlyph(edge.headTo, hook === 'right' ? '◄' : '►'), 'edge')
}

/**
 * Write each lane label onto its own row, centred on the run but slid to
 * the nearest stretch free of crossing verticals, arrowheads and earlier
 * labels — clearing a crossing line under a label would sever it.
 */
function placeLaneLabels(canvas: Canvas, labels: LaneLabel[]): void {
  for (const { text, y, lo, hi } of labels) {
    const tw = stringWidth(text)
    const lastStart = hi - 1 - tw
    if (y >= canvas.h) continue
    const clear = (start: number, row = y): boolean => {
      for (let x = start; x < start + tw; x++) {
        if (x >= canvas.w) return false
        const i = canvas.idx(x, row)
        if (canvas.occupied[i] === 1) return false
        if ((canvas.mask[i] & (U | D)) !== 0) return false
        if (canvas.ch[i] !== ' ') return false
      }
      return true
    }
    // A run too short for its label takes the row above it (else below),
    // starting where the run does: the label reads beside the arrow and
    // the run stays as short as the layout made it.
    if (lastStart < lo + 1) {
      const row = [y - 1, y + 1].find((r) => r >= 0 && r < canvas.h && clear(lo + 1, r))
      if (row !== undefined) drawTextOverEdges(canvas, text, lo + 1, row, 'edgeLabel')
      continue
    }
    const mid = Math.min(Math.max(half(lo + hi) - half(tw), lo + 1), lastStart)
    let at = mid
    for (let d = 0; ; d++) {
      const left = mid - d
      const right = mid + d
      if (left < lo + 1 && right > lastStart) break
      if (left >= lo + 1 && clear(left)) {
        at = left
        break
      }
      if (right <= lastStart && clear(right)) {
        at = right
        break
      }
    }
    drawTextOverEdges(canvas, text, at, y, 'edgeLabel')
  }
}

/**
 * Edge labels queued while routing and written once every route has
 * landed (`flushLabels`), so a label knows what it sits on: it interrupts
 * a line the way a lane label interrupts its lane (the text sits across the
 * line, which stays readable either side — a cardinality on its own bus
 * row, a label across a return climbing past it) and stops short of a box
 * or other text.
 */
/** Queue a label to be written after every line, so it interrupts them. */
function flushLabels(canvas: Canvas): LaneLabel[] {
  const inline: LaneLabel[] = []
  const seen = new Set<string>()
  for (const { label, row, x, edge, alts } of canvas.labels.splice(0)) {
    // Edges reading alike onto one head: one label names them all.
    const key = `${row}:${x}:${label}`
    if (seen.has(key)) continue
    seen.add(key)
    const glyphs = [...measured(label)]
    const width = glyphs.reduce((sum, [, cw]) => sum + cw, 0)
    const run = (r: number, c: number): number => (r >= 0 && r < canvas.h && c >= 0 ? labelRun(canvas, glyphs, r, c) : 0)
    const inside = (r: number, c: number): boolean => c >= 0 && c < canvas.w && r >= 0 && r < canvas.h
    // Touching another label, the two read as one word: that row is taken.
    const touches = (r: number, c: number): boolean =>
      [c - 1, c + width].some((k) => inside(r, k) && canvas.role[canvas.idx(k, r)] === 'edgeLabel')
    // Written over another edge's line it cuts that line and reads as its
    // name; over its own line it sits in a gap of it, which is fine.
    const foreign = (r: number, c: number): boolean => {
      const owners = inside(r, c) ? canvas.owners.get(canvas.idx(c, r)) : undefined
      return owners !== undefined && !owners.has(edge)
    }
    const covers = (r: number, c: number, pad = 0): boolean =>
      Array.from({ length: width + 2 * pad }, (_, k) => c - pad + k).some((k) => foreign(r, k))
    const fits = (r: number, c: number): boolean => run(r, c) === glyphs.length && !touches(r, c)
    // The layout's other spots for it come first, each taken only when it
    // is free with a cell clear of every other edge. Then its own row, and
    // the rows above and below: two labels routed onto one row (adjacent
    // buses into one rank) would truncate each other.
    const alt = alts?.find((a) => fits(a.row, a.x) && !covers(a.row, a.x, 1))
    const free = [row, row - 1, row + 1].filter((r) => fits(r, x))
    const clear = free.filter((r) => !covers(r, x))
    // Moved off its row, it still has to sit against its own line.
    const byOwn = (r: number): boolean =>
      [r - 1, r, r + 1].some((y) =>
        Array.from({ length: width }, (_, k) => x + k).some((c) => inside(y, c) && canvas.owners.get(canvas.idx(c, y))?.has(edge)),
      )
    const [at, x0] = alt !== undefined ? [alt.row, alt.x] : [clear.find(byOwn) ?? clear[0] ?? free[0] ?? row, x]
    // No two labels stack: one over the other, the reader cannot tell
    // which line each names. The later one moves onto a stretch of line
    // that only its edge uses, written across it as a lane label is.
    const stacked = [at - 1, at + 1].some((r) =>
      Array.from({ length: width }, (_, k) => x0 + k).some((c) => inside(r, c) && canvas.role[canvas.idx(c, r)] === 'edgeLabel'),
    )
    const own = stacked ? ownRun(canvas, edge, width + 6) : null
    if (own !== null) {
      inline.push({ text: ` ${label} `, ...own })
      continue
    }
    // With no free row it still touches another label: it starts a cell
    // late, or ends a cell early on an ellipsis, so the two do not read as
    // one word.
    const isLabel = (c: number): boolean => inside(at, c) && canvas.role[canvas.idx(c, at)] === 'edgeLabel'
    const ax = isLabel(x0 - 1) ? x0 + 1 : x0
    const cut = run(at, ax)
    const span = (n: number): number => glyphs.slice(0, n).reduce((sum, [, cw]) => sum + cw, 0)
    const shown: [string, number][] = isLabel(ax + span(cut))
      ? [...glyphs.slice(0, Math.max(0, cut - 2)), ...(cut >= 2 ? [['…', 1] as [string, number]] : [])]
      : glyphs.slice(0, cut)
    const shownW = shown.reduce((sum, [, cw]) => sum + cw, 0)
    canvas.written.push({ row: at, x: ax, w: shownW, edge, cut: shownW < width })
    let cx = ax
    for (const [c, cw] of shown) {
      if (cw === 0) continue
      for (let k = 0; k < cw; k++) canvas.mask[canvas.idx(cx + k, at)] = 0
      canvas.set(cx, at, c, 'edgeLabel')
      for (let k = 1; k < cw; k++) canvas.set(cx + k, at, CONT, 'edgeLabel')
      cx += cw
    }
  }
  return inline
}

/** The longest level stretch of at least `least` cells that `edge` alone runs on, as a lane label's span. */
function ownRun(canvas: Canvas, edge: number, least: number): { y: number; lo: number; hi: number } | null {
  const level = (i: number): boolean => {
    const owners = canvas.owners.get(i)
    return owners?.size === 1 && owners.has(edge) && (canvas.mask[i] & (L | R)) !== 0 && (canvas.mask[i] & (U | D)) === 0 && canvas.ch[i] === ' '
  }
  let best: { y: number; lo: number; hi: number } | null = null
  for (let y = 0; y < canvas.h; y++) {
    for (let x = 0, start = -1; x <= canvas.w; x++) {
      const on = x < canvas.w && level(canvas.idx(x, y))
      if (on && start === -1) start = x
      if (on || start === -1) continue
      if (x - start >= least && (best === null || x - start > best.hi - best.lo - 1)) best = { y, lo: start - 1, hi: x }
      start = -1
    }
  }
  return best
}

/** How many of `glyphs` fit from `(x, row)` before a non-blank cell. */
function labelRun(canvas: Canvas, glyphs: [string, number][], row: number, startX: number): number {
  let x = startX
  for (let n = 0; n < glyphs.length; n++) {
    const cw = glyphs[n][1]
    if (x + cw > canvas.w) return n
    for (let k = 0; k < cw; k++) {
      const i = canvas.idx(x + k, row)
      if (canvas.ch[i] !== ' ' || canvas.occupied[i]) return n
    }
    x += cw
  }
  return glyphs.length
}
