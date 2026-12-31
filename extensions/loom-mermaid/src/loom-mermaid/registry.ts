import type { Canvas } from './canvas.ts'
import { architecture } from './diagrams/architecture.ts'
import { classDiagram } from './diagrams/class.ts'
import { er } from './diagrams/er.ts'
import { flowchart } from './diagrams/flowchart.ts'
import { gitgraph } from './diagrams/gitgraph.ts'
import { mindmap } from './diagrams/mindmap.ts'
import { pie } from './diagrams/pie.ts'
import { sequence } from './diagrams/sequence.ts'
import { state } from './diagrams/state.ts'
import { timeline } from './diagrams/timeline.ts'
import { c4 } from './diagrams/c4.ts'
import { gantt } from './diagrams/gantt.ts'
import { journey } from './diagrams/journey.ts'
import { kanban } from './diagrams/kanban.ts'
import { quadrant } from './diagrams/quadrant.ts'
import { requirement } from './diagrams/requirement.ts'
import { xychart } from './diagrams/xychart.ts'
import { type Limits, stripControls } from './labels.ts'
import { headerKind, statementsOf } from './statements.ts'

export type DiagramKind =
  | 'architecture'
  | 'flowchart'
  | 'state'
  | 'class'
  | 'er'
  | 'sequence'
  | 'pie'
  | 'mindmap'
  | 'timeline'
  | 'gitgraph'
  | 'c4'
  | 'gantt'
  | 'journey'
  | 'kanban'
  | 'quadrant'
  | 'requirement'
  | 'xychart'

export interface Diagram {
  kind: DiagramKind
  headers: string[]
  render(
    src: string,
    limits: Limits,
  ): {
    canvas: Canvas
    warnings: string[]
    classDefs: Record<string, Record<string, string>>
  } | null
  renderDown?: Diagram['render']
}

const DIAGRAMS: Diagram[] = [
  architecture,
  flowchart,
  state,
  classDiagram,
  er,
  sequence,
  pie,
  mindmap,
  timeline,
  gitgraph,
  c4,
  gantt,
  journey,
  kanban,
  quadrant,
  requirement,
  xychart,
]

export function diagramFor(src: string): Diagram | null {
  const header = headerKind(statementsOf(src))
  if (header === null) return null
  return DIAGRAMS.find((d) => d.headers.includes(header)) ?? null
}

export function diagramKind(src: string): DiagramKind | null {
  return diagramFor(stripControls(src))?.kind ?? null
}
