// Lines of code with their numbers, as a diff or as they are. Pi's own CodeLines colours only what is on screen.
import type { CodeToken } from "@earendil-works/elanor-react";
import { type CodeColors, CodeLines, codeLanguage, type ShownLines, useCodeColors, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type CSSProperties, memo, type PointerEvent, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import styles from "./code-view.module.css";
import { messages } from "./messages.ts";
import { type Code, changedParts, indentOf, type LineRow, type Mark, type Pair, type Row, sideBySide } from "./src/rows.ts";

/** Two of `rows` by their index, and all between them. */
export type Picked = { readonly rows: readonly Row[]; readonly from: number; readonly to: number };
/** Lets people pick lines. A file can be shown as several lists of rows, so each call says which. */
export type Picker = {
  readonly picked: Picked | undefined;
  readonly onPick: (rows: readonly Row[], row: number, extend: boolean) => void;
  readonly onDrag: (rows: readonly Row[], from: number, to: number, isDone: boolean) => void;
  /** What stands under a row, by its index. */
  readonly under: (rows: readonly Row[]) => ReadonlyMap<number, ReactNode>;
};

type LinesProps = {
  readonly code: Code;
  readonly path: string;
  readonly picker?: Picker | undefined;
  /** The old lines beside the new ones. */
  readonly isSplit?: boolean;
};

const PLAIN: CodeColors = { from: 0, lines: [] };
const SIGNS = { same: "", add: "+", remove: "−" } as const;
/** Deeper code than this leaves too little room on a phone for the rest of a long line. */
const INDENT_MAX = 16;
const isOld = (row: LineRow) => row.change === "remove";

export function Lines({ code: { rows, old, new: now }, path, picker, isSplit = false }: LinesProps) {
  const [shown, setShown] = useState<ShownLines>();
  const language = codeLanguage(path);
  const isDiff = old !== "" || rows.some((row) => row.kind === "gap" || row.change !== "same");
  const pairs = useMemo(() => (isSplit ? sideBySide(rows) : rows.map((_, index): Pair => ({ left: index, right: index }))), [rows, isSplit]);
  const onScreen = useMemo(() => {
    // Until it is known what is on screen: the first ones.
    const { from, to } = shown ?? { from: 0, to: 64 };
    return pairs.slice(from, to).flatMap(({ left, right }) => [left, right].flatMap((index) => (index === undefined ? [] : (rows[index] ?? []))));
  }, [rows, pairs, shown]);
  const oldColors = useCodeColors(old, language, partOf(onScreen, true));
  const newColors = useCodeColors(now, language, partOf(onScreen, false));
  const texts = useMemo(() => pairs.map(({ left, right }) => rows[right ?? left ?? 0]?.text ?? ""), [rows, pairs]);
  const digits = String(rows.reduce((most, row) => (row.kind === "line" ? Math.max(most, row.old ?? 0, row.new ?? 0) : most), 0)).length;
  const under = useMemo(() => picker?.under(rows), [picker, rows]);
  const drag = useDrag(rows, picker);
  const onPick = picker?.onPick;
  const picked = picker?.picked?.rows === rows ? picker.picked : undefined;
  const line = useCallback(
    (at: number) => {
      const { left, right } = pairs[at] ?? {};
      const draw = (index: number | undefined, side: "old" | "new" | undefined) => {
        const row = index === undefined ? undefined : rows[index];
        if (index === undefined || row?.kind !== "line") return <div className={styles.nothing} />;
        const { from, lines } = isOld(row) ? oldColors : newColors;
        return (
          <Line
            index={index}
            isDiff={isDiff}
            isPicked={picked !== undefined && index >= picked.from && index <= picked.to}
            onPick={onPick}
            row={row}
            rows={rows}
            side={side ?? (isOld(row) ? "old" : "new")}
            tokens={lines[row.codeIndex - from]}
          />
        );
      };
      const first = left === undefined ? undefined : rows[left];
      const said = [...new Set([left, right])].flatMap((index) => (index === undefined ? [] : (under?.get(index) ?? [])));
      return (
        <>
          {first?.kind === "gap" ? (
            <div className={styles.gap}>
              <span aria-hidden="true">⋯</span> {first.section}
            </div>
          ) : isSplit ? (
            <div className={styles.pair}>
              {draw(left, "old")}
              {draw(right, "new")}
            </div>
          ) : (
            draw(left, undefined)
          )}
          {said.length > 0 ? <div className={styles.underLine}>{said}</div> : null}
        </>
      );
    },
    [rows, pairs, isSplit, oldColors, newColors, picked, onPick, isDiff, under],
  );
  return (
    <div
      className={styles.lines}
      data-code-view-lines=""
      data-selectable=""
      onPointerDown={picker && drag}
      style={{ "--digits": `${digits}ch` } as CSSProperties}
    >
      <CodeLines colors={PLAIN} line={line} lines={texts} onShown={setShown} />
    </div>
  );
}

type LineProps = {
  readonly rows: readonly Row[];
  readonly index: number;
  readonly row: LineRow;
  readonly side: "old" | "new";
  readonly isDiff: boolean;
  readonly isPicked: boolean;
  readonly tokens: readonly CodeToken[] | undefined;
  readonly onPick: Picker["onPick"] | undefined;
};

/** Drawn again only when it changes itself: a drag over the lines of a long file has to keep up with the finger. */
const Line = memo(function Line({ rows, index, row, side, isDiff, isPicked, tokens, onPick }: LineProps) {
  return (
    <div
      className={styles.line}
      data-change={row.change}
      data-picked={isPicked || undefined}
      data-row={index}
      style={{ "--indent": `${Math.min(indentOf(row.text), INDENT_MAX)}ch` } as CSSProperties}
    >
      <LineNumber line={row[side]} onPick={onPick && ((extend) => onPick(rows, index, extend))} sign={isDiff ? SIGNS[row.change] : undefined} />
      <Tokens line={row.new} marks={changedParts(row)} text={row.text} tokens={tokens} />
    </div>
  );
});

/** Drags over line numbers to pick lines: a mouse from any, a finger from a picked one, because elsewhere it scrolls. */
function useDrag(rows: readonly Row[], picker: Picker | undefined) {
  const stop = useRef<() => void>(undefined);
  useEffect(() => () => stop.current?.(), []);
  return (event: PointerEvent<HTMLElement>) => {
    const target = event.target as HTMLElement;
    const start = rowAt(target);
    if (!picker || start === undefined || event.button !== 0 || !target.closest("button")) return;
    const picked = picker.picked?.rows === rows ? picker.picked : undefined;
    const isPicked = picked !== undefined && start >= picked.from && start <= picked.to;
    const isMouse = event.pointerType === "mouse";
    if (!isMouse && !isPicked) return;
    // A finger moves the end that it holds.
    const anchor = isMouse || !picked ? start : start === picked.from ? picked.to : picked.from;
    const lines = event.currentTarget;
    let end = start;
    let isMoved = false;
    const move = ({ clientX, clientY }: globalThis.PointerEvent) => {
      const over = document.elementFromPoint(clientX, clientY);
      const row = over && lines.contains(over) ? rowAt(over) : undefined;
      if (row === undefined || row === end) return;
      end = row;
      isMoved = true;
      picker.onDrag(rows, anchor, end, false);
    };
    const left = new AbortController();
    const done = () => {
      left.abort();
      if (isMoved) picker.onDrag(rows, anchor, end, true);
    };
    stop.current?.();
    stop.current = () => left.abort();
    window.addEventListener("pointermove", move, { signal: left.signal });
    for (const type of ["pointerup", "pointercancel"]) window.addEventListener(type, done, { signal: left.signal });
  };
}

function rowAt(element: Element): number | undefined {
  const row = element.closest("[data-row]")?.getAttribute("data-row");
  return row == null ? undefined : Number(row);
}

type LineNumberProps = { readonly line: number | undefined; readonly sign: string | undefined; readonly onPick: ((extend: boolean) => void) | undefined };

function LineNumber({ line, sign, onPick }: LineNumberProps) {
  const { t } = useMessages(messages);
  const content = (
    <>
      <span>{line}</span>
      {sign === undefined ? null : <span aria-hidden="true">{sign}</span>}
    </>
  );
  if (line === undefined || !onPick) return <span className={styles.number}>{content}</span>;
  return (
    <button aria-label={t("pickLine", line)} className={styles.number} onClick={(event) => onPick(event.shiftKey)} type="button">
      {content}
    </button>
  );
}

type TokensProps = {
  readonly text: string;
  readonly tokens: readonly CodeToken[] | undefined;
  readonly marks: readonly Mark[];
  /** Its number in the file as it is now. */
  readonly line: number | undefined;
};

function Tokens({ text, tokens = [{ content: text }], marks, line }: TokensProps) {
  let at = 0;
  return (
    <code data-line={line}>
      {tokens.flatMap(({ content, color }) => {
        const from = at;
        at += content.length;
        // A token can hold a mark's edge, so it is cut there.
        const cuts = [...new Set([from, ...marks.flat().filter((cut) => cut > from && cut < at), at])];
        return cuts.slice(0, -1).map((start, index) => (
          <span data-changed={marks.some(([first, end]) => start >= first && start < end) || undefined} key={start} style={{ color }}>
            {text.slice(start, cuts[index + 1])}
          </span>
        ));
      })}
    </code>
  );
}

/** Which lines of a side's code these rows hold. */
function partOf(rows: readonly Row[], old: boolean): ShownLines {
  const lines = rows.flatMap((row) => (row.kind === "line" && isOld(row) === old ? row.codeIndex : []));
  return { from: lines[0] ?? 0, to: (lines.at(-1) ?? -1) + 1 };
}
