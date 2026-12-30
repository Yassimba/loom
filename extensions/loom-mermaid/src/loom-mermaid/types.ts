export type Role = 'border' | 'text' | 'edge' | 'edgeLabel' | 'title' | 'none'

export interface Span {
  text: string
  role: Role
  classes?: string[]
  href?: string
}

export interface MermaidArt {
  plain: string[]
  styled: Span[][]
  width: number
  classDefs: Record<string, Record<string, string>>
  warnings: string[]
}
