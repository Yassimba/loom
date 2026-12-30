// A change as a list of the functions, classes and types it touched. One is open at a time.
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { useMemo, useState } from "react";
import styles from "./code-view.module.css";
import type { Picked } from "./lines.tsx";
import { messages } from "./messages.ts";
import { Counts, type LineNote, PickableLines, type PickLine } from "./parts.tsx";
import type { Code } from "./src/rows.ts";
import type { SymbolChange, SymbolKind } from "./src/symbols.ts";

const SHORT: Readonly<Record<SymbolKind, string>> = { function: "fn", class: "class", type: "type", value: "const" };

type SymbolsProps = {
  readonly path: string;
  /** Of the whole file: it colours the lines. */
  readonly code: Code;
  readonly changes: readonly SymbolChange[];
  readonly picked: Picked | undefined;
  readonly note: LineNote | undefined;
  readonly onPick: PickLine | undefined;
};

export function Symbols({ path, code, changes, picked, note, onPick }: SymbolsProps) {
  const { t } = useMessages(messages);
  const [open, setOpen] = useState(changes.length === 1 ? changes[0]?.id : undefined);
  return (
    <ul className={styles.symbols}>
      {changes.map((each) => (
        <li key={each.id}>
          <button
            aria-expanded={open === each.id}
            className={styles.symbol}
            data-change={each.kind === "rest" ? undefined : each.change}
            onClick={() => setOpen(open === each.id ? undefined : each.id)}
            title={each.name + each.parameters}
            type="button"
          >
            {each.kind === "rest" ? (
              <span className={styles.symbolName}>{t("otherLines")}</span>
            ) : (
              <>
                <small>{SHORT[each.kind]}</small>
                <span className={styles.symbolName}>
                  <b>{each.name}</b>
                  {each.parameters}
                </span>
                {each.change === "changed" ? null : <small>{t(each.change)}</small>}
              </>
            )}
            <Counts file={each} />
          </button>
          {open === each.id ? <OpenSymbol change={each} code={code} note={note} onPick={onPick} path={path} picked={picked} /> : null}
        </li>
      ))}
    </ul>
  );
}

type OpenSymbolProps = Omit<SymbolsProps, "changes"> & { readonly change: SymbolChange };

function OpenSymbol({ change, code, ...rest }: OpenSymbolProps) {
  const shown = useMemo(() => ({ ...code, rows: change.rows }), [code, change]);
  return (
    <div className={styles.symbolLines}>
      <PickableLines {...rest} code={shown} />
    </div>
  );
}

const CHANGES = ["added", "changed", "removed"] as const;
const COUNTS = { added: "countAdded", changed: "countChanged", removed: "countRemoved" } as const;

/** "2 added, 1 changed" */
export function SymbolCounts({ changes }: { readonly changes: readonly SymbolChange[] }) {
  const { t } = useMessages(messages);
  const symbols = changes.filter(({ kind }) => kind !== "rest");
  return (
    <span className={styles.symbolCounts}>
      {CHANGES.map((change) => {
        const count = symbols.filter((each) => each.change === change).length;
        return count > 0 ? (
          <span data-change={change} key={change}>
            {t(COUNTS[change], count)}
          </span>
        ) : null;
      })}
    </span>
  );
}
