import { measured, stringWidth } from './width.ts'

export interface Limits {
  wrap: number
  lines: number
  label: number
  collapse?: boolean
}

export const LIMITS: Limits[] = [
  { wrap: 24, lines: 8, label: 48 },
  { wrap: 24, lines: 4, label: 28 },
  { wrap: 16, lines: 3, label: 16 },
  { wrap: 12, lines: 2, label: 10 },
  { wrap: 16, lines: 3, label: 16, collapse: true },
]
export const DEFAULT_LIMITS: Limits = LIMITS[0]

/** Same list as `TOKEN_BREAK_CHARS` in grok-build's `text_wrap.rs`. */
const LABEL_BREAK_CHARS = ['_', '-', '.', '/']

export const asciiLower = (s: string): string => s.replace(/[A-Z]/g, (c) => c.toLowerCase())
export const asciiUpper = (s: string): string => s.replace(/[a-z]/g, (c) => c.toUpperCase())

/**
 * Control characters, except tab and line breaks. They take a column in our count but not on
 * screen, so boxes would not line up. Some could also send commands to the terminal.
 */
const CONTROLS = /[\0-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/g

export const stripControls = (src: string): string => src.replace(CONTROLS, '')

export function srcLines(src: string): string[] {
  const out = src.split('\n').map((l) => (l.endsWith('\r') ? l.slice(0, -1) : l))
  if (out.length > 0 && out[out.length - 1] === '') out.pop()
  return out
}

const ALNUM = /[\p{Alphabetic}\p{N}]/u

const isAlphanumeric = (c: string): boolean => ALNUM.test(c)

export const isIdChar = (c: string): boolean => isAlphanumeric(c) || c === '_'

const ENTITY_LOOKAHEAD = 10

const NAMED_ENTITIES: Record<string, string> = {
  lt: '<',
  gt: '>',
  amp: '&',
  quot: '"',
  apos: "'",
}

function decodeEntityBody(body: string): string | null {
  const named = NAMED_ENTITIES[body]
  if (named !== undefined) return named
  if (!body.startsWith('#')) return null
  const num = body.slice(1)
  const hex = /^[xX]/.test(num)
  const digits = hex ? num.slice(1) : num
  if (!(hex ? /^[0-9a-fA-F]+$/ : /^[0-9]+$/).test(digits)) return null
  const code = Number.parseInt(digits, hex ? 16 : 10)
  if (code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return null
  if (code < 0x20 || (code >= 0x7f && code <= 0x9f)) return null
  return String.fromCodePoint(code)
}

export function decodeHtmlEntities(s: string): string {
  if (!s.includes('&')) return s
  const chars = [...s]
  let out = ''
  let i = 0
  while (i < chars.length) {
    if (chars[i] !== '&') {
      out += chars[i]
      i++
      continue
    }
    const hi = Math.min(i + 1 + ENTITY_LOOKAHEAD, chars.length)
    let semi = -1
    for (let j = i + 1; j < hi; j++) {
      if (chars[j] === ';') {
        semi = j
        break
      }
    }
    const decoded = semi === -1 ? null : decodeEntityBody(chars.slice(i + 1, semi).join(''))
    if (decoded === null) {
      out += '&'
      i++
    } else {
      out += decoded
      i = semi + 1
    }
  }
  return out
}

function stripMarkdown(s: string): string {
  const noCode = [...s].filter((c) => c !== '`').join('')
  const noStrong = noCode.replaceAll('**', '').replaceAll('__', '')
  const chars = [...noStrong]
  let out = ''
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i]
    const inWord =
      i > 0 &&
      isAlphanumeric(chars[i - 1]) &&
      chars[i + 1] !== undefined &&
      isAlphanumeric(chars[i + 1])
    if ((c === '*' || c === '_') && !inWord) continue
    out += c
  }
  return out.trim()
}

const HTML_FORMAT_TAGS = new Set([
  'b',
  'strong',
  'i',
  'em',
  'u',
  's',
  'strike',
  'del',
  'ins',
  'mark',
  'small',
  'big',
  'sub',
  'sup',
  'code',
  'kbd',
  'samp',
  'var',
  'tt',
  'span',
  'font',
  'q',
  'abbr',
  'cite',
  'pre',
])

function htmlTagAt(chars: string[], start: number): { name: string; end: number } | null {
  let i = start + 1
  if (chars[i] === '/') i++
  const nameStart = i
  while (i < chars.length && /^[0-9A-Za-z]$/.test(chars[i])) i++
  if (i === nameStart) return null
  const name = chars.slice(nameStart, i).join('')
  while (i < chars.length && chars[i] !== '>') {
    if (chars[i] === '<') return null
    i++
  }
  return chars[i] === '>' ? { name, end: i + 1 } : null
}

function stripHtmlTags(s: string): string {
  const chars = [...s]
  let out = ''
  let i = 0
  while (i < chars.length) {
    if (chars[i] === '<') {
      const tag = htmlTagAt(chars, i)
      if (tag) {
        const lower = tag.name.toLowerCase()
        if (lower === 'br') {
          out += '\n'
          i = tag.end
          continue
        }
        if (HTML_FORMAT_TAGS.has(lower)) {
          i = tag.end
          continue
        }
      }
    }
    out += chars[i]
    i++
  }
  return out
}

function unwrap(s: string, open: string, close: string): string | null {
  return s.length >= open.length + close.length && s.startsWith(open) && s.endsWith(close)
    ? s.slice(open.length, s.length - close.length)
    : null
}

export function cleanLabel(raw: string, breaks = false): string {
  const trimmed = stripHtmlTags(raw.trim())
    .replace(/\n/g, breaks ? '\n' : ' ')
    .trim()
  const unquoted = (unwrap(trimmed, '"', '"') ?? unwrap(trimmed, "'", "'") ?? trimmed).trim()
  const md = unwrap(unquoted, '`', '`')
  return decodeHtmlEntities(md === null ? unquoted : stripMarkdown(md.trim()))
}

export function displayGenerics(s: string): string {
  let out = ''
  let open = false
  for (const c of s) {
    if (c === '~') {
      out += open ? '>' : '<'
      open = !open
    } else {
      out += c
    }
  }
  return out
}

function lastBreak(s: string): number {
  let best = -1
  for (const c of LABEL_BREAK_CHARS) best = Math.max(best, s.lastIndexOf(c))
  return best
}

export function wrapLabel(label: string, width: number, maxLines: number): string[] {
  width = Math.max(1, width)
  const lines: string[] = []
  let cur = ''
  let curW = 0

  for (const para of label.split('\n')) {
  for (const word of para.split(/\s+/).filter((w) => w !== '')) {
    const ww = stringWidth(word)
    if (ww > width) {
      if (cur !== '') {
        lines.push(cur)
        cur = ''
      }
      let chunk = ''
      let chunkW = 0
      for (const [ch, cw] of measured(word)) {
        if (chunkW + cw > width && chunk !== '') {
          const p = lastBreak(chunk)
          const carry = p === -1 ? '' : chunk.slice(p + 1)
          lines.push(p === -1 ? chunk : chunk.slice(0, p + 1))
          chunk = carry
          chunkW = stringWidth(carry)
        }
        chunk += ch
        chunkW += cw
      }
      cur = chunk
      curW = chunkW
    } else if (cur === '') {
      cur = word
      curW = ww
    } else if (curW + 1 + ww <= width) {
      cur += ` ${word}`
      curW += 1 + ww
    } else {
      lines.push(cur)
      cur = word
      curW = ww
    }
  }
  if (cur !== '') lines.push(cur)
  cur = ''
  curW = 0
  }
  if (lines.length === 0) lines.push('')

  if (lines.length > maxLines) {
    lines.length = maxLines
    const target = Math.max(1, width - 1)
    let s = ''
    let sw = 0
    for (const [ch, cw] of measured(lines[lines.length - 1])) {
      if (sw + cw > target) break
      s += ch
      sw += cw
    }
    lines[lines.length - 1] = `${s}…`
  }
  return lines
}

export function fitLabel(label: string, inner: number): string {
  if (stringWidth(label) <= inner) return label
  let out = ''
  let used = 0
  for (const [c, cw] of measured(label)) {
    if (used + cw + 1 > inner) break
    out += c
    used += cw
  }
  return `${out}…`
}
