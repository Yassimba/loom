// Lines of code with their numbers, as a diff or as they are. Pi's own CodeLines colours only what is on screen.
import type { CodeToken } from "@earendil-works/elanor-react";
import { type CodeColors, CodeLines, codeLanguage, type ShownLines, useCodeColors, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useCallback, useMemo, useState } from "react";
import styles from "./code-view.module.css";
import { messages } from "./messages.ts";
import { type Code, changedParts, type LineRow, type Mark, type Row } from "./src/rows.ts";

/** Two of `rows` by their index, and all between them. */
export type Picked = { readonly rows: readonly Row[]; readonly from: number; readonly to: number };

type LinesProps = {
  readonly code: Code;
  readonly path: string;
  readonly picked?: Picked | undefined;
  readonly onPick?: (row: number, extend: boolean) => void;
  /** Stands under a row. */
  readonly note?: { readonly row: number; readonly content: ReactNode } | undefined;
};

const PLAIN: CodeColors = { from: 0, lines: [] };
const SIGNS = { same: "", add: "+", remove: "−" } as const;
const isOld = (row: LineRow) => row.change === "remove";

export function Lines({ code: { rows, old, new: now }, path, picked, onPick, note }: LinesProps) {
  const [shown, setShown] = useState<ShownLines>();
  const language = codeLanguage(path);
  const isDiff = old !== "" || rows.some((row) => row.kind === "gap" || row.change !== "same");
  const oldColors = useCodeColors(old, language, partOf(rows, shown, true));
  const newColors = useCodeColors(now, language, partOf(rows, shown, false));
  const texts = useMemo(() => rows.map(({ text }) => text), [rows]);
  const line = useCallback(
    (index: number) => {
      const row = rows[index];
      if (!row) return null;
      if (row.kind === "gap")
        return (
          <div className={styles.gap}>
            <span aria-hidden="true">⋯</span> {row.section}
          </div>
        );
      const { from, lines } = isOld(row) ? oldColors : newColors;
      const isPicked = picked !== undefined && index >= picked.from && index <= picked.to;
      const drawn = (
        <div className={styles.line} data-change={row.change} data-picked={isPicked || undefined}>
          {isDiff ? <LineNumber line={row.old} onPick={onPick} row={index} /> : null}
          <LineNumber line={row.new} onPick={onPick} row={index} />
          {isDiff ? (
            <span aria-hidden="true" className={styles.sign}>
              {SIGNS[row.change]}
            </span>
          ) : null}
          <Tokens line={row.new} marks={changedParts(row)} text={row.text} tokens={lines[row.codeIndex - from]} />
        </div>
      );
      if (note?.row !== index) return drawn;
      return (
        <>
          {drawn}
          <div className={styles.underLine}>{note.content}</div>
        </>
      );
    },
    [rows, oldColors, newColors, picked, onPick, isDiff, note],
  );
  return (
    <div className={styles.lines} data-code-view-lines="" data-diff={isDiff || undefined} data-selectable="">
      <CodeLines colors={PLAIN} line={line} lines={texts} onShown={setShown} />
    </div>
  );
}

type LineNumberProps = { readonly line: number | undefined; readonly row: number; readonly onPick: LinesProps["onPick"] };

function LineNumber({ line, row, onPick }: LineNumberProps) {
  const { t } = useMessages(messages);
  if (line === undefined || !onPick) return <span className={styles.number}>{line}</span>;
  return (
    <button aria-label={t("pickLine", line)} className={styles.number} onClick={(event) => onPick(row, event.shiftKey)} type="button">
      {line}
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

/** Which lines of a side's code the rows on screen hold. Until those are known: the first rows. */
function partOf(rows: readonly Row[], shown: ShownLines | undefined, old: boolean): ShownLines {
  const { from, to } = shown ?? { from: 0, to: 64 };
  const lines = rows.slice(from, to).flatMap((row) => (row.kind === "line" && isOld(row) === old ? row.codeIndex : []));
  return { from: lines[0] ?? 0, to: (lines.at(-1) ?? -1) + 1 };
}
