import type { Diagram } from '../registry.ts'
import { headerKind, splitTop, statementsOf } from '../statements.ts'
import { flowchart } from './flowchart.ts'

const STYLING = /^(Update|Add|Show|Hide|Lay|accTitle|accDescr)/

const quoted = (text: string): string => text.replace(/"/g, "'").replace(/\|/g, '/')

const unquoted = (text: string): string => text.trim().replace(/^"(.*)"$/, '$1')

function argumentsOf(body: string): { args: string[]; named: Record<string, string | undefined> } {
  const args: string[] = []
  const named: Record<string, string | undefined> = {}
  for (const arg of splitTop(body, (c) => c === ',')) {
    const [, name, value] = /^\s*\$(\w+)\s*=(.*)$/.exec(arg) ?? []
    if (name === undefined) args.push(unquoted(arg))
    else named[name] = unquoted(value)
  }
  return { args, named }
}

export const c4: Diagram = {
  kind: 'c4',
  headers: ['c4context', 'c4container', 'c4component', 'c4dynamic', 'c4deployment'],
  render(src, limits) {
    const statements = statementsOf(src)
    const header = headerKind(statements)
    if (header === null || !c4.headers.includes(header)) return null
    const out = ['flowchart TD']
    const dropped: string[] = []
    let open = 0

    for (const st of statements.slice(1)) {
      const title = /^title\s+(.+)$/.exec(st)
      if (title !== null) {
        out.splice(1, 0, `subgraph c4title["${quoted(title[1])}"]`)
        open++
        continue
      }
      if (st === '}') {
        if (open > 0) out.push('end')
        open = Math.max(0, open - 1)
        continue
      }
      const call = /^(\w+)\s*\((.*)\)\s*(\{)?$/.exec(st)
      if (call === null || STYLING.test(st)) {
        if (!STYLING.test(st)) dropped.push(st)
        continue
      }
      const [, macro, body, brace] = call
      const { args, named } = argumentsOf(body)
      if (/^(Bi)?Rel/.test(macro)) {
        // `RelIndex` starts with a step number. `Rel_Back` points the other way.
        const [a, b, label, techn = named.techn] = macro === 'RelIndex' ? args.slice(1) : args
        if (a === undefined || b === undefined) dropped.push(st)
        else {
          const [from, to] = macro.endsWith('Back') ? [b, a] : [a, b]
          const words = [label, techn ? `[${techn}]` : ''].filter(Boolean).join(' ')
          const text = words ? `|"${quoted(words)}"|` : ''
          out.push(`${from} ${macro.startsWith('Bi') ? '<-->' : '-->'}${text} ${to}`)
        }
        continue
      }
      const [id, label, ...rest] = args
      if (id === undefined) {
        dropped.push(st)
        continue
      }
      if (brace !== undefined) {
        out.push(`subgraph ${id}["${quoted(label ?? id)}"]`)
        open++
        continue
      }
      const kind = macro.replace(/_/g, ' ').toLowerCase()
      const [techn = named.techn, descr = named.descr] = /^(Container|Component)/.test(macro) ? rest : ['', rest[0]]
      const lines = [`«${kind}»`, label ?? id, techn ? `[${techn}]` : '', descr ?? ''].filter(Boolean).map(quoted)
      const text = `"${lines.join('<br/>')}"`
      out.push(/db$/i.test(macro.replace(/_Ext$/, '')) ? `${id}[(${text})]` : `${id}[${text}]`)
    }
    while (open-- > 0) out.push('end')
    const drawn = flowchart.render(out.join('\n'), { ...limits, lines: limits.lines + 3 })
    if (drawn === null) return null
    drawn.warnings.push(...dropped.map((st) => `dropped, unreadable statement: "${st}"`))
    return drawn
  },
}
