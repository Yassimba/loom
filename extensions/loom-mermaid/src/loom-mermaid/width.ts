import { WIDTHS } from './width-data.ts'

/** The original of this renderer is in Rust. The width per code point comes from the `unicode-width` crate. */

const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' })

const VS16 = 0xfe0f
const isRegionalIndicator = (cp: number): boolean => cp >= 0x1f1e6 && cp <= 0x1f1ff

function codePointWidth(cp: number): number {
  let lo = 0
  let hi = WIDTHS.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const run = WIDTHS[mid]
    if (cp < run[0]) hi = mid - 1
    else if (cp > run[1]) lo = mid + 1
    else return run[2]
  }
  return 1
}

function clusterWidth(cluster: string): number {
  let w = 0
  let vs16 = false
  let regional = 0
  for (const ch of cluster) {
    const cp = ch.codePointAt(0) as number
    if (cp === VS16) vs16 = true
    if (isRegionalIndicator(cp)) regional++
    const cw = codePointWidth(cp)
    if (cw > w) w = cw
  }
  return vs16 || regional >= 2 ? 2 : w
}

export function* measured(s: string): Generator<[string, number]> {
  for (const { segment } of segmenter.segment(s)) yield [segment, clusterWidth(segment)]
}

export function stringWidth(s: string): number {
  let w = 0
  for (const { segment } of segmenter.segment(s)) w += clusterWidth(segment)
  return w
}
