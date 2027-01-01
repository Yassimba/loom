import { type AnnotationSubject, AROUND_MAX } from "./contract.ts";

export type Passage = Pick<AnnotationSubject, "from" | "thing" | "path" | "nth" | "call" | "entry" | "through" | "start" | "end" | "before" | "text" | "after">;

type Piece = { readonly node: Text; readonly at: number };
type Shown = { readonly text: string; readonly pieces: readonly Piece[] };

export const ROW = "[data-row-key]";
const CELL = "td, th";
const BLOCK = `address, article, blockquote, dd, div, dl, dt, figcaption, h1, h2, h3, h4, h5, h6, li, ol, p, pre, section, summary, table, ul, text, ${CELL}`;
const BLOCK_OR_PART = `${BLOCK}, thead, tbody, tfoot, tr`;
/** Not part of the message: the time, a formula's hidden copy, a line that is fading out. */
const LEFT_OUT = "time, .katex-mathml, [data-transcript-handover]";

export function shownText(row: Element): Shown {
  const pieces: Piece[] = [];
  const styles = new Map<Element, { readonly selectable: boolean; readonly pre: boolean }>();
  const styleOf = (element: Element) => {
    let style = styles.get(element);
    if (style === undefined) {
      const computed = getComputedStyle(element);
      style = {
        selectable: (computed.userSelect || computed.getPropertyValue("-webkit-user-select")) !== "none",
        pre: computed.whiteSpace.startsWith("pre") || computed.whiteSpace === "break-spaces",
      };
      styles.set(element, style);
    }
    return style;
  };
  let text = "";
  let block: Element | null = null;
  const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    if (!(node instanceof Text)) {
      if (node instanceof HTMLBRElement && text !== "") text += "\n";
      continue;
    }
    const parent = node.parentElement;
    if (parent === null || node.data === "" || parent.closest(LEFT_OUT) !== null) continue;
    const { selectable, pre } = styleOf(parent);
    if (!selectable) continue;
    if (!pre && node.data.trim() === "" && besideBlock(node)) continue;
    const own = parent.closest(BLOCK);
    if (block !== null && own !== block && text !== "" && !text.endsWith("\n")) text += sameLine(block, own) ? "\t" : "\n";
    block = own;
    pieces.push({ node, at: text.length });
    text += pre ? node.data : node.data.replace(/\s/g, " ");
  }
  return { text, pieces };
}

const besideBlock = (node: Text): boolean => [node.previousSibling, node.nextSibling].some((each) => each instanceof Element && each.matches(BLOCK_OR_PART));

function sameLine(one: Element, other: Element | null): boolean {
  const row = one.closest(CELL)?.parentElement;
  return row !== undefined && row !== null && other?.closest(CELL)?.parentElement === row;
}

function part(shown: Shown, range: Range): { readonly start: number; readonly end: number } | undefined {
  let start: number | undefined;
  let end = 0;
  for (const { node, at } of shown.pieces) {
    if (!range.intersectsNode(node)) continue;
    const from = node === range.startContainer ? range.startOffset : 0;
    const to = node === range.endContainer ? range.endOffset : node.length;
    if (from >= to) continue;
    start ??= at + from;
    end = at + to;
  }
  if (start === undefined) return undefined;
  const text = shown.text.slice(start, end);
  if (text.trim() === "") return undefined;
  return { start: start + text.length - text.trimStart().length, end: end - (text.length - text.trimEnd().length) };
}

export function transcriptOf(mark: Range | Element): HTMLElement | undefined {
  const node = mark instanceof Element ? mark : mark.commonAncestorContainer;
  const element = node instanceof Element ? node : node.parentElement;
  return element?.closest<HTMLElement>("[data-transcript]") ?? undefined;
}

/** The Steps pane doesn't name its conversation, but the conversation shows a line for its run. */
export function ownsSteps(transcript: Element, steps: Element): boolean {
  if (document.querySelectorAll("[data-transcript]").length === 1) return true;
  return [...steps.querySelectorAll("[data-step]")].some((step) =>
    transcript.querySelector(`[data-scroll-anchor="${CSS.escape(`run:${step.getAttribute("data-step")}`)}"]`),
  );
}

export function passageIn(transcript: Element, range: Range): Passage | undefined {
  const found: { row: Element; shown: Shown; start: number; end: number }[] = [];
  for (const row of transcript.querySelectorAll(ROW)) {
    if (!range.intersectsNode(row)) continue;
    const shown = shownText(row);
    const held = part(shown, range);
    if (held !== undefined) found.push({ row, shown, ...held });
  }
  const first = found[0];
  const last = found.at(-1);
  if (first === undefined || last === undefined) return undefined;
  const entry = entryOf(first.row);
  const through = last === first ? undefined : entryOf(last.row);
  return {
    from: first.row.querySelector("[data-transcript-answer]") !== null ? "answer" : said(first.row, entry),
    ...(entry === undefined ? {} : { entry }),
    ...(through === undefined ? {} : { through }),
    start: first.start,
    end: last.end,
    before: withoutHalfEmoji(first.shown.text.slice(Math.max(0, first.start - AROUND_MAX), first.start)),
    text: found.map(({ shown, start, end }) => shown.text.slice(start, end)).join("\n\n"),
    after: withoutHalfEmoji(last.shown.text.slice(last.end, last.end + AROUND_MAX)),
  };
}

const withoutHalfEmoji = (text: string): string => text.replace(/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/g, "");

export function entryOf(row: Element): number | undefined {
  const id = /^entry:([1-9]\d*)$/.exec(row.getAttribute("data-scroll-anchor") ?? "")?.[1];
  return id === undefined ? undefined : Number(id);
}

const said = (row: Element, entry: number | undefined): "message" | "other" =>
  entry === undefined || row.querySelector("[data-transcript-marker], [data-transcript-entry], [data-transcript-call], [data-genui-card]")
    ? "other"
    : "message";

export function rangeOf(transcript: Element, passage: Passage): Range | undefined {
  if (passage.thing !== undefined || passage.entry === undefined) return undefined;
  const row = (entry: number) => transcript.querySelector(`${ROW}[data-scroll-anchor="entry:${entry}"]`);
  const first = row(passage.entry);
  const last = passage.through === undefined ? first : row(passage.through);
  if (first === null || last === null) return undefined;
  const start = pointAt(shownText(first), passage.start, "start");
  const end = pointAt(shownText(last), passage.end, "end");
  if (start === undefined || end === undefined) return undefined;
  const range = document.createRange();
  range.setStart(...start);
  range.setEnd(...end);
  return passageIn(transcript, range)?.text === passage.text ? range : undefined;
}

function pointAt({ pieces }: Shown, offset: number, edge: "start" | "end"): [Text, number] | undefined {
  for (const { node, at } of pieces) {
    const inside = offset - at;
    if (edge === "start" ? inside >= 0 && inside < node.length : inside > 0 && inside <= node.length) return [node, inside];
  }
  return undefined;
}
