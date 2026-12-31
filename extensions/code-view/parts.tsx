// What the cards and the pane both show of a file and its change.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey, Location } from "@earendil-works/pi-roam/v1/harness";
import type { ChangedFile, FilePatch } from "@earendil-works/pi-roam/v1/vcs";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { useConversationLocation } from "@earendil-works/pi-roam/v1/web/sessions";
import { type ReactNode, useMemo } from "react";
import styles from "./code-view.module.css";
import { Lines, type Picker } from "./lines.tsx";
import { messages } from "./messages.ts";
import { folderOf, nameOf } from "./src/rank.ts";
import { rowsOfPatch } from "./src/rows.ts";

/** A longer patch is generated text or data, and drawing it would hold up the page. */
export const PATCH_MAX = 256 * 1024;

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

/** A circle, ticked once it is read. Pi has only the ticked one. */
export const ReadIcon = ({ isRead }: { readonly isRead: boolean }) => (
  <svg aria-hidden="true" fill="none" height="1em" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24" width="1em">
    <circle cx="12" cy="12" r="8.5" />
    {isRead ? <path d="m8 12.3 2.8 2.8L16.2 9.6" strokeLinecap="round" strokeLinejoin="round" /> : null}
  </svg>
);

type DiffBodyProps = {
  readonly file: ChangedFile;
  readonly patch: FilePatch;
  readonly picker?: Picker | undefined;
  readonly isSplit?: boolean;
};

export function DiffBody({ file, patch: { text, cut }, picker, isSplit = false }: DiffBodyProps) {
  const { t } = useMessages(messages);
  const isTooLarge = cut || text.length > PATCH_MAX;
  const code = useMemo(() => (isTooLarge ? undefined : rowsOfPatch(text)), [text, isTooLarge]);
  if (file.binary) return <Note>{t("notText")}</Note>;
  if (!code) return <Note>{t("tooLarge")}</Note>;
  if (code.rows.length === 0) return <Note>{t("nameOnly")}</Note>;
  return <Lines code={code} isSplit={isSplit} path={file.path} picker={picker} />;
}
