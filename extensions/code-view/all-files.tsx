// All files of the project as a tree, below the changed ones.
import { FileTree } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { ChevronRightIcon, ExpandMoreIcon, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useMemo, useState } from "react";
import styles from "./code-view.module.css";
import { messages } from "./messages.ts";
import { Helper } from "./own.ts";
import { Note } from "./parts.tsx";
import { treeOf } from "./src/file-tree.ts";
import { NO_FIELDS, useRead } from "./use-read.ts";

type AllFilesProps = {
  readonly session: SessionId;
  readonly conversation: ConversationKey;
  readonly reads: number;
  readonly current: string | undefined;
  readonly onOpen: (path: string) => void;
};

export function AllFiles({ session, conversation, reads, current, onOpen }: AllFilesProps) {
  const { t } = useMessages(messages);
  const [isOpen, setOpen] = useState(false);
  const helper = useHeld(Helper, { session }, NO_FIELDS);
  const { value: found, error } = useRead(helper, isOpen ? `${reads}` : undefined, async (_source, ctx) =>
    helper.kind === "ready" ? helper.held.can.send?.files({ conversation }, ctx) : undefined,
  );
  const items = useMemo(() => found && treeOf(found.paths), [found]);
  if (helper.kind !== "ready" || !helper.held.can.send) return null;
  return (
    <section className={styles.allFiles}>
      <button aria-expanded={isOpen} className={styles.file} onClick={() => setOpen(!isOpen)} type="button">
        {isOpen ? <ExpandMoreIcon /> : <ChevronRightIcon />}
        <span className={styles.name}>{t("allFiles")}</span>
      </button>
      {!isOpen ? null : error !== undefined ? (
        <Note>{error}</Note>
      ) : !items ? (
        <Note>{t("loading")}</Note>
      ) : (
        <FileTree.Root aria-label={t("allFiles")} currentId={current ?? null} items={items}>
          {({ node, isFolder }) => (
            <FileTree.Item title={node.id} {...(!isFolder && { onClick: () => onOpen(node.id) })}>
              <FileTree.ItemIcon />
              <FileTree.ItemLabel>{node.name}</FileTree.ItemLabel>
            </FileTree.Item>
          )}
        </FileTree.Root>
      )}
      {isOpen && found?.cut ? <Note>{t("onlyFirst")}</Note> : null}
    </section>
  );
}
