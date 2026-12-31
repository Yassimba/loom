// The lines that a diff or a part of a file shows, each with its place in the code it is coloured by.
import { diffWordsWithSpace, parsePatch } from "diff";

export type LineChange = "same" | "add" | "remove";
export type LineRow = {
  readonly kind: "line";
  readonly change: LineChange;
  readonly text: string;
  /** Line numbers, from 1. */
  readonly old?: number;
  readonly new?: number;
  /** The index in `Code.old` or `Code.new`: a removed line's in the old one. */
  readonly codeIndex: number;
  /** The line that this one took the place of, or that took its place. */
  readonly other?: string;
};
/** Lines are left out here. `section`: the function that git says the next ones are in. */
export type Row = LineRow | { readonly kind: "gap"; readonly section: string; readonly text: "" };
/** Each side is coloured as one text, so that a comment that opens on one line colours the next. */
export type Code = { readonly rows: readonly Row[]; readonly old: string; readonly new: string };

/** One file's patch, as git writes it. It has no rows when only the mode or the name changed, or the file is binary. */
export function rowsOfPatch(patch: string): Code {
  const rows: Row[] = [];
  const before: string[] = [];
  const after: string[] = [];
  const sections = [...patch.matchAll(/^@@ [^@]+ @@ ?(.*)$/gm)].map(([, section]) => section ?? "");
  for (const [index, hunk] of (parsePatch(patch)[0]?.hunks ?? []).entries()) {
    let { oldStart, newStart } = hunk;
    if (index > 0 || oldStart > 1 || newStart > 1) rows.push({ kind: "gap", section: sections[index] ?? "", text: "" });
    for (const line of hunk.lines) {
      const text = line.slice(1);
      if (line[0] === "-") rows.push({ kind: "line", change: "remove", text, old: oldStart++, codeIndex: before.push(text) - 1 });
      else if (line[0] === "+") rows.push({ kind: "line", change: "add", text, new: newStart++, codeIndex: after.push(text) - 1 });
      else if (line[0] === " ") {
        before.push(text);
        rows.push({ kind: "line", change: "same", text, old: oldStart++, new: newStart++, codeIndex: after.push(text) - 1 });
      }
    }
  }
  return { rows: withOthers(rows), old: before.join("\n"), new: after.join("\n") };
}

/** The file before the change, from a patch with all its lines. */
export function oldTextOf(patch: string): string {
  const { old } = rowsOfPatch(patch);
  return old && !/^[- ][^\n]*\n\\ No newline/m.test(patch) ? `${old}\n` : old;
}

/** Pairs each run of removed lines with the added ones right after it, line by line. */
function withOthers(rows: readonly Row[]): Row[] {
  const paired = [...rows];
  const endOf = (at: number, change: LineChange): number => {
    for (let end = at; ; end++) {
      const row = rows[end];
      if (row?.kind !== "line" || row.change !== change) return end;
    }
  };
  for (let at = 0; at < rows.length; at++) {
    const row = rows[at];
    if (row?.kind !== "line" || row.change !== "remove") continue;
    const added = endOf(at, "remove");
    const end = endOf(added, "add");
    for (let index = 0; index < Math.min(added - at, end - added); index++) {
      const [before, after] = [rows[at + index], rows[added + index]];
      if (before?.kind !== "line" || after?.kind !== "line") continue;
      paired[at + index] = { ...before, other: after.text };
      paired[added + index] = { ...after, other: before.text };
    }
    at = end - 1;
  }
  return paired;
}

/** What stands beside each other: a row of each side, or the same one on both. By their index. */
export type Pair = { readonly left?: number; readonly right?: number };

/** The old lines beside the new ones, each removed line beside the one that took its place. */
export function sideBySide(rows: readonly Row[]): Pair[] {
  const pairs: Pair[] = [];
  let [removed, added]: [number[], number[]] = [[], []];
  const flush = () => {
    for (let at = 0; at < Math.max(removed.length, added.length); at++) {
      const [left, right] = [removed[at], added[at]];
      pairs.push({ ...(left !== undefined && { left }), ...(right !== undefined && { right }) });
    }
    [removed, added] = [[], []];
  };
  for (const [index, row] of rows.entries()) {
    const change = row.kind === "line" ? row.change : "same";
    // Lines that are removed after added ones start a change of their own.
    if (change === "same" || (change === "remove" && added.length > 0)) flush();
    if (change === "remove") removed.push(index);
    else if (change === "add") added.push(index);
    else pairs.push({ left: index, right: index });
  }
  flush();
  return pairs;
}

/** How far the text of a line starts from the edge, in characters. A tab counts for two, as it is drawn. */
export const indentOf = (text: string) => (/^[ \t]*/.exec(text)?.[0] ?? "").replaceAll("\t", "  ").length;

/** Tells one patch from another in a few characters. */
export function fingerprintOf(patch: string): string {
  let [a, b] = [5381, 52711];
  for (let at = 0; at < patch.length; at++) {
    const code = patch.charCodeAt(at);
    a = (Math.imul(a, 33) ^ code) | 0;
    b = (Math.imul(b, 31) + code) | 0;
  }
  return `${patch.length}.${(a >>> 0).toString(36)}.${(b >>> 0).toString(36)}`;
}

/** Characters `from` up to `to` of a line. */
export type Mark = readonly [from: number, to: number];

/** The parts of a line that its other one lacks. None when the two share too little: then the whole line is new. */
export function changedParts({ change, text, other }: LineRow): readonly Mark[] {
  if (other === undefined || text.length + other.length > 1000) return [];
  const marks: Mark[] = [];
  let at = 0;
  let shared = 0;
  const [before, after] = change === "add" ? [other, text] : [text, other];
  for (const { value, added, removed } of diffWordsWithSpace(before, after)) {
    if (change === "add" ? removed : added) continue;
    if (added || removed) marks.push([at, at + value.length]);
    else shared += value.trim().length;
    at += value.length;
  }
  return shared * 3 < Math.min(text.trim().length, other.trim().length) ? [] : marks;
}

/** Leaves out what did not change, but for the lines around a change. */
export function foldUnchanged(rows: readonly Row[], around = 3): Row[] {
  const near = new Set<number>();
  for (const [index, row] of rows.entries())
    if (row.kind === "line" && row.change !== "same") for (let at = index - around; at <= index + around; at++) near.add(at);
  // A sign that one line is left out takes as much room as the line.
  for (const index of rows.keys())
    if (!near.has(index) && (index === 0 || near.has(index - 1)) && (index === rows.length - 1 || near.has(index + 1))) near.add(index);
  return rows
    .map((row, index): Row => (near.has(index) ? row : { kind: "gap", section: "", text: "" }))
    .filter((row, index, all) => row.kind !== "gap" || all[index - 1]?.kind !== "gap");
}

export function countsOf(rows: readonly Row[]) {
  const count = (change: LineChange) => rows.filter((row) => row.kind === "line" && row.change === change).length;
  return { additions: count("add"), deletions: count("remove") };
}

/** Lines `from` to `to` of a file, both included, and always one. Past its end there are none. */
export function rowsOfFile(text: string, from = 1, to = Number.POSITIVE_INFINITY): Code {
  const lines = text.split("\n");
  // The line break that ends a file starts no line.
  if (lines.at(-1) === "") lines.pop();
  const rows = lines
    .slice(from - 1, Math.max(from, to))
    .map((line, index): Row => ({ kind: "line", change: "same", text: line, new: from + index, codeIndex: from + index - 1 }));
  return { rows, old: "", new: text };
}

const isLine = (row: Row) => row.kind === "line";
const DIFF_SIGNS = { same: " ", add: "+", remove: "-" };

/** Where some lines are now. Of removed lines only the file. */
export function lineSpan(rows: readonly Row[]): readonly [first: number, last: number] | undefined {
  const numbers = rows.filter(isLine).flatMap((row) => row.new ?? []);
  const [first, last] = [numbers[0], numbers.at(-1)];
  return first === undefined || last === undefined ? undefined : [first, last];
}

/** The lines as a diff writes them. */
export const diffTextOf = (rows: readonly Row[]) =>
  rows
    .filter(isLine)
    .map(({ change, text }) => DIFF_SIGNS[change] + text)
    .join("\n");

export const hasMixedLineEndings = (text: string) => /\r(?!\n)/.test(text) || (text.includes("\r\n") && /(^|[^\r])\n/.test(text));
