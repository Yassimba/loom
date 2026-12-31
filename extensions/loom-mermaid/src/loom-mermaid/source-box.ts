import { srcLines, stripControls } from './labels.ts'
import { sat } from './layout.ts'
import type { MermaidArt, Span } from './types.ts'
import { measured, stringWidth } from './width.ts'

export function sourceBox(src: string, maxWidth?: number): MermaidArt {
  src = stripControls(src)
  const header = src.split(/\s+/).filter((w) => w !== '')[0] ?? 'diagram'
  const title = ` mermaid: ${header} `
  const limit = maxWidth === undefined ? undefined : Math.max(8, sat(maxWidth, 4))

  const body = srcLines(src)
    .map((l) => expandTabs(l).replace(/\s+$/, ''))
    .reduce<{ started: boolean; lines: string[] }>(
      (acc, l) => {
        if (!acc.started && l === '') return acc
        acc.started = true
        acc.lines.push(...chunkLine(l, limit))
        return acc
      },
      { started: false, lines: [] },
    ).lines

  // Not `Math.max(...)`: that fails on very long sources.
  const contentW = body.reduce((w, l) => Math.max(w, stringWidth(l)), stringWidth(title))
  const inner = contentW + 2

  const plain: string[] = []
  const styled: Span[][] = []

  const rule = '─'.repeat(sat(inner, stringWidth(title)))
  plain.push(`╭${title}${rule}╮`)
  styled.push([
    { text: '╭', role: 'border' },
    { text: title, role: 'title' },
    { text: `${rule}╮`, role: 'border' },
  ])

  for (const line of body) {
    const pad = ' '.repeat(sat(contentW, stringWidth(line)))
    plain.push(`│ ${line}${pad} │`)
    styled.push([
      { text: '│ ', role: 'border' },
      { text: line, role: 'text' },
      { text: `${pad} │`, role: 'border' },
    ])
  }

  const bottom = `╰${'─'.repeat(inner)}╯`
  plain.push(bottom)
  styled.push([{ text: bottom, role: 'border' }])

  return { plain, styled, width: inner + 2, classDefs: {}, warnings: [] }
}

function expandTabs(line: string): string {
  if (!line.includes('\t')) return line
  let out = ''
  let col = 0
  for (const [c, cw] of measured(line)) {
    if (c === '\t') {
      const pad = 4 - (col % 4)
      out += ' '.repeat(pad)
      col += pad
    } else {
      out += c
      col += cw
    }
  }
  return out
}

function chunkLine(line: string, limit: number | undefined): string[] {
  if (limit === undefined || stringWidth(line) <= limit) return [line]
  const out: string[] = []
  let cur = ''
  let curW = 0
  for (const [c, cw] of measured(line)) {
    if (curW + cw > limit && cur !== '') {
      out.push(cur)
      cur = ''
      curW = 0
    }
    cur += c
    curW += cw
  }
  if (cur !== '') out.push(cur)
  return out
}
