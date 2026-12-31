import type { Edge } from './graph.ts'
import { stringWidth } from './width.ts'

export const PAD = 1
export const GAP_X = 3
export const GAP_Y = 2
export const MAX_CANVAS_CELLS = 1 << 21

export const sat = (a: number, b: number): number => Math.max(0, a - b)
export const half = (n: number): number => Math.floor(n / 2)

export const mid = (h: number): number => half(h) - (h % 2 === 0 ? 1 : 0)

export const labelCols = (text: string, max: number): number => Math.min(stringWidth(text), max)

export const labelStart = (arrowX: number, text: string, left: boolean, max: number): number =>
  left ? sat(arrowX, labelCols(text, max) + 1) : arrowX + 2

export function edgeText(edge: Edge): string | null {
  const joined = [edge.cardFrom ?? '', edge.label ?? (edge.cardFrom && edge.cardTo ? ':' : ''), edge.cardTo ?? '']
    .filter((part) => part !== '')
    .join(' ')
  return joined === '' ? null : joined
}

export interface Placed {
  x: number
  y: number
  w: number
  h: number
  cx: number
  cy: number
  rank: number
}
