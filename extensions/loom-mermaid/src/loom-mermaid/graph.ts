import { asciiUpper } from './labels.ts'

export const MAX_NODES = 128
export const MAX_EDGES = 512
export const MAX_GROUPS = 24
export const MAX_GROUP_DEPTH = 6
export const MAX_MEMBERS = 8

export type Shape = 'rect' | 'round' | 'diamond'

export type Head =
  | 'none'
  | 'arrow'
  | 'circle'
  | 'cross'
  | 'triangle'
  | 'diamondFill'
  | 'diamondOpen'

export type LineKind = 'solid' | 'dotted' | 'thick'

type Dir = 'down' | 'up' | 'right' | 'left'

export interface Node {
  label: string
  shape: Shape
  sections?: string[][]
  classes?: string[]
  href?: string
}

export interface Edge {
  from: number
  to: number
  label: string | null
  cardFrom?: string
  cardTo?: string
  headTo: Head
  headFrom: Head
  line: LineKind
  fromAnchor?: Anchor
  toAnchor?: Anchor
}

export interface Anchor {
  node: number
  x: number
  y: number
  w: number
  h: number
}

export interface Group {
  id: string
  label: string
  parent: number | null
}

export function parseDir(token: string): Dir {
  switch (asciiUpper(token)) {
    case 'LR':
      return 'right'
    case 'RL':
      return 'left'
    case 'BT':
      return 'up'
    default:
      return 'down'
  }
}

export class Graph {
  nodes: Node[] = []
  edges: Edge[] = []
  index = new Map<string, number>()
  groups: Group[] = []
  nodeGroup: (number | null)[] = []
  curGroup: number | null = null
  truncated: string | null = null
  warnings: string[] = []
  classDefs: Record<string, Record<string, string>> = {}
  dir: Dir = 'down'

  constructor(dir: Dir = 'down') {
    this.dir = dir
  }

  marked(text: string | null, what: string): { text: string | null; name: string | null } {
    const hit = text === null ? null : /^(.*?)\s*:::([A-Za-z0-9_-]*[A-Za-z0-9_])$/s.exec(text)
    if (hit === null) return { text, name: null }
    this.warnings.push(`${what}: \`:::${hit[2]}\` goes after the bracket, not inside the text`)
    return { text: hit[1], name: hit[2] }
  }

  nodeIndex(id: string, raw: string | null, shape: Shape): number | null {
    const { text: label, name } = this.marked(raw, `node "${id}"`)
    const existing = this.index.get(id)
    if (existing !== undefined) {
      if (label !== null) {
        this.nodes[existing].label = label
        this.nodes[existing].shape = shape
      }
      if (name !== null) this.addClass(existing, name)
      this.nodeGroup[existing] ??= this.curGroup
      return existing
    }
    if (this.nodes.length >= MAX_NODES) {
      this.truncated ??= `node cap (${MAX_NODES}) reached`
      return null
    }
    this.index.set(id, this.nodes.length)
    this.nodes.push({ label: label ?? id, shape })
    this.nodeGroup.push(this.curGroup)
    if (name !== null) this.addClass(this.nodes.length - 1, name)
    return this.nodes.length - 1
  }

  nodeLabel(id: string, raw: string): number | null {
    const { text: label, name } = this.marked(raw, `node "${id}"`)
    const existing = this.index.get(id)
    if (existing !== undefined) {
      if (label !== null) this.nodes[existing].label = label
      if (name !== null) this.addClass(existing, name)
      return existing
    }
    return this.nodeIndex(id, label, 'round')
  }

  addClass(idx: number, name: string): void {
    const node = this.nodes[idx]
    node.classes ??= []
    if (!node.classes.includes(name)) node.classes.push(name)
  }

  applyClasses(assignments: [string[], string[]][]): void {
    for (const [ids, names] of assignments) {
      for (const id of ids) {
        const idx = this.index.get(id.trim())
        if (idx === undefined) continue
        for (const name of names) {
          if (name.trim() !== '') this.addClass(idx, name.trim())
        }
      }
    }
  }

  applyHrefs(hrefs: [string, string][]): void {
    for (const [id, url] of hrefs) {
      const idx = this.index.get(id.trim())
      if (idx !== undefined) this.nodes[idx].href = url
    }
  }

  drop(st: string): void {
    if (this.truncated === null) this.warnings.push(`dropped, unreadable statement: "${st}"`)
  }

  pushEdge(edge: Edge): boolean {
    if (this.edges.length >= MAX_EDGES) {
      this.truncated ??= `edge cap (${MAX_EDGES}) reached`
      return false
    }
    const { text } = this.marked(edge.label ?? null, 'edge label')
    this.edges.push(text === edge.label ? edge : { ...edge, label: text })
    return true
  }
}
