// What the cards and the pane both show of a file and its change.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey, Location } from "@earendil-works/pi-roam/v1/harness";
import type { ChangedFile, FilePatch } from "@earendil-works/pi-roam/v1/vcs";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { useConversationLocation } from "@earendil-works/pi-roam/v1/web/sessions";
import { type ReactNode, useMemo } from "react";
import styles from "./code-view.module.css";
import { Lines, type Picked } from "./lines.tsx";
import { messages } from "./messages.ts";
import { folderOf, nameOf } from "./src/rank.ts";
import { type Code, type Row, rowsOfPatch } from "./src/rows.ts";

/** A longer patch is generated text or data, and drawing it would hold up the page. */
const PATCH_MAX = 256 * 1024;

export const Note = ({ children }: { readonly children: ReactNode }) => <p className={styles.note}>{children}</p>;

type InFolderProps = {
  readonly session: SessionId;
  readonly conversation: ConversationKey;
  readonly children: (at: Location) => ReactNode;
};

/** Gives its content the folder that the conversation works in. */
export function InFolder({ session, conversation, children }: InFolderProps) {
  const { t } = useMessages(messages);
  const where = useConversationLocation(session, conversation);
  if (where.kind === "loading") return <Note>{t("loading")}</Note>;
  if (where.kind === "failed") return <Note>{where.error}</Note>;
  if (where.kind !== "ready" || !where.chosen) return <Note>{t("noFolder")}</Note>;
  return children(where.chosen);
}

/** The folder gives way first when there is little room. */
export function FileName({ path }: { readonly path: string }) {
  const folder = folderOf(path);
  return (
    <span className={styles.fileName}>
      {folder && <span>{folder}/</span>}
      <b>{nameOf(path)}</b>
    </span>
  );
}

export function Counts({ file: { additions, deletions } }: { readonly file: Pick<ChangedFile, "additions" | "deletions"> }) {
  return (
    <span className={styles.counts}>
      {additions > 0 && <span data-change="add">+{additions}</span>}
      {deletions > 0 && <span data-change="remove">−{deletions}</span>}
    </span>
  );
}

type DiffBodyProps = {
  readonly file: ChangedFile;
  readonly patch: FilePatch;
  readonly picked?: Picked | undefined;
  readonly onPick?: PickLine;
  readonly note?: LineNote | undefined;
};
export type PickLine = (rows: readonly Row[], row: number, extend: boolean) => void;
/** What someone picked in these rows, and what is said under them. */
export type LineNote = { readonly rows: readonly Row[]; readonly row: number; readonly content: ReactNode };

export function DiffBody({ file, patch: { text, cut }, picked, onPick, note }: DiffBodyProps) {
  const { t } = useMessages(messages);
  const isTooLarge = cut || text.length > PATCH_MAX;
  const code = useMemo(() => (isTooLarge ? undefined : rowsOfPatch(text)), [text, isTooLarge]);
  if (file.binary) return <Note>{t("notText")}</Note>;
  if (!code) return <Note>{t("tooLarge")}</Note>;
  if (code.rows.length === 0) return <Note>{t("nameOnly")}</Note>;
  return <PickableLines code={code} note={note} onPick={onPick} path={file.path} picked={picked} />;
}

type PickableLinesProps = Pick<DiffBodyProps, "picked" | "note"> & { readonly code: Code; readonly path: string; readonly onPick: PickLine | undefined };

export function PickableLines({ code, path, picked, note, onPick }: PickableLinesProps) {
  const pick = useMemo(() => onPick && ((row: number, extend: boolean) => onPick(code.rows, row, extend)), [code, onPick]);
  return (
    <Lines
      code={code}
      note={note?.rows === code.rows ? note : undefined}
      path={path}
      picked={picked?.rows === code.rows ? picked : undefined}
      {...(pick && { onPick: pick })}
    />
  );
}
