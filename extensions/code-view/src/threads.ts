// Where the comments of Pi's own review stand in the lines that are shown.
import type { LineRow, Row } from "./rows.ts";

/** The most lines that Pi keeps of what a comment is on, and characters of each. */
const QUOTE_LINES_MAX = 50;
const QUOTE_CHARS_MAX = 4000;

export type Place = { readonly side: "old" | "new"; readonly line: number; readonly endLine: number; readonly quote: string[] };
type Comment = { readonly comment: string; readonly parent: string };
export type Thread<C> = { readonly start: C; readonly replies: readonly C[] };

/** The first comment of each thread with its replies, oldest first. */
export function threadsOf<C extends Comment>(comments: readonly C[]): Thread<C>[] {
  const replies = Map.groupBy(comments, ({ parent }) => parent);
  return (replies.get("") ?? []).map((start) => ({ start, replies: replies.get(start.comment) ?? [] }));
}

/** What a comment on these rows is on: the lines as they are now, or removed ones when there are no others. */
export function placeOf(rows: readonly Row[]): Place | undefined {
  const lines = rows.filter((row): row is LineRow => row.kind === "line");
  const side = lines.some((row) => row.new !== undefined) ? "new" : "old";
  const own = lines.filter((row) => row[side] !== undefined);
  const [line, endLine] = [own[0]?.[side], own.at(-1)?.[side]];
  if (line === undefined || endLine === undefined) return undefined;
  // The last lines: a comment is found again by the last one.
  return { side, line, endLine, quote: own.slice(-QUOTE_LINES_MAX).map(({ text }) => text.slice(0, QUOTE_CHARS_MAX)) };
}

/** The row that a comment stands under: its last line, also when that moved. None when its lines are gone or not shown. */
export function rowOfPlace(rows: readonly Row[], { side, endLine, quote }: Place): number | undefined {
  const own = [...rows.entries()].flatMap(([index, row]) =>
    row.kind === "line" && row[side] !== undefined ? [{ index, line: row[side], text: row.text.slice(0, QUOTE_CHARS_MAX) }] : [],
  );
  const holds = (last: number) => quote.every((text, at) => own[last - quote.length + 1 + at]?.text === text);
  const still = own.findIndex(({ line, text }) => line === endLine && (quote.length === 0 || text === quote.at(-1)));
  if (still >= 0) return own[still]?.index;
  const moved = quote.length === 0 ? -1 : own.findIndex((_, last) => holds(last));
  return own[moved]?.index;
}
