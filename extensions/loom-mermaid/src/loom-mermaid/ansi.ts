import { type ClassStyle, resolveClassStyle } from './class-style.ts'
import type { MermaidArt, Role } from './types.ts'

const ESC = String.fromCharCode(27)
const OSC8 = `${ESC}]8;;`
const ST = `${ESC}\\`

export type AnsiTheme = Partial<Record<Role, string>>

export const DEFAULT_THEME: AnsiTheme = {
  border: '2',
  edge: '36',
  edgeLabel: '2;36',
  title: '1',
}

const rgb = (hex: string, sgr: 38 | 48): string =>
  `${sgr};2;${[1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)).join(';')}`

export function classSgr(st: ClassStyle, role: Role, fallback?: string): string | undefined {
  const color = role === 'border' && st.stroke !== undefined ? rgb(st.stroke, 38) : fallback
  const p = [...(st.bold === true ? ['1'] : []), ...(color === undefined ? [] : [color])]
  return p.length > 0 ? p.join(';') : undefined
}

export function toAnsi(art: MermaidArt, theme: AnsiTheme = DEFAULT_THEME): string[] {
  return art.styled.map((row) =>
    row
      .map((span) => {
        const cls = resolveClassStyle(span.classes, art.classDefs)
        const sgr = cls !== null ? classSgr(cls, span.role, theme[span.role]) : theme[span.role]
        const text = sgr === undefined ? span.text : `${ESC}[${sgr}m${span.text}${ESC}[0m`
        return span.href === undefined ? text : `${OSC8}${span.href}${ST}${text}${OSC8}${ST}`
      })
      .join(''),
  )
}
