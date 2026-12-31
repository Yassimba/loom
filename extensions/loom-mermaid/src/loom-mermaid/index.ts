import type { Canvas } from './canvas.ts'
import { LIMITS, stripControls } from './labels.ts'
import { type Diagram, diagramFor } from './registry.ts'
import { frontmatterTitle } from './statements.ts'
import type { MermaidArt } from './types.ts'
import { stringWidth } from './width.ts'

export { type AnsiTheme, classSgr, DEFAULT_THEME, toAnsi } from './ansi.ts'
export { type ClassStyle, contrastOn, resolveClassStyle } from './class-style.ts'
export { type DiagramKind, diagramKind } from './registry.ts'
export { sourceBox } from './source-box.ts'
export type { MermaidArt, Role, Span } from './types.ts'

export function render(src: string, options: { maxWidth?: number } = {}): MermaidArt | null {
  src = stripControls(src)
  if (src.trim() === '') return null
  const diagram = diagramFor(src)
  if (diagram === null) return null
  let drawn: ReturnType<Diagram['render']> = null
  let art: ReturnType<Canvas['toLines']> = { plain: [], styled: [], width: 0 }
  let collapsed = false
  fitting: for (const [draw, collapse] of [
    [diagram.render, false],
    [diagram.renderDown, false],
    [diagram.render, true],
  ] as const) {
    if (draw === undefined) continue
    for (const limits of LIMITS) {
      if ((limits.collapse === true) !== collapse) continue
      const candidate = draw(src, limits)
      if (candidate === null) {
        if (draw === diagram.renderDown) break
        return null
      }
      drawn = candidate
      collapsed = collapse
      art = drawn.canvas.toLines()
      if (options.maxWidth === undefined || art.width <= options.maxWidth) break fitting
    }
  }
  if (drawn === null) return null
  if (collapsed && /^\s*subgraph\b|^\s*state\s+\S+\s*\{/m.test(src)) {
    drawn.warnings.push('too wide for the space: subgraphs drawn collapsed, one box each')
  }

  const title = frontmatterTitle(src)
  if (title !== null) {
    const tw = stringWidth(title)
    art.width = Math.max(art.width, tw)
    const pad = ' '.repeat(Math.floor((art.width - tw) / 2))
    art.plain.unshift(pad + title, '')
    art.styled.unshift(
      pad === ''
        ? [{ text: title, role: 'title' }]
        : [
            { text: pad, role: 'none' },
            { text: title, role: 'title' },
          ],
      [],
    )
  }
  return { ...art, classDefs: drawn.classDefs, warnings: drawn.warnings }
}
