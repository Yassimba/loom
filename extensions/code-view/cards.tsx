// Code and diffs in a card of a chat. Each is read with the rights of the person who looks at it, and again after each turn.
import { appendedPath, resolvedPath, type SessionId } from "@earendil-works/pi-roam/v1";
import { FILES_TEXT_MAX, Files } from "@earendil-works/pi-roam/v1/files";
import type { ConversationKey, Location } from "@earendil-works/pi-roam/v1/harness";
import { Vcs } from "@earendil-works/pi-roam/v1/vcs";
import { useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { FileLinks, useFileLink } from "@earendil-works/pi-roam/v1/web/files";
import { useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { type ReactNode, useMemo } from "react";
import { genuiExtension } from "../genui/contract.web.ts";
import { Diff, FileView } from "./card-parts.ts";
import { type FileChange, readChange } from "./changes.ts";
import styles from "./code-view.module.css";
import { PaneToken } from "./contract.web.ts";
import { Lines } from "./lines.tsx";
import { messages } from "./messages.ts";
import { Counts, DiffBody, FileName, InFolder, Note } from "./parts.tsx";
import { rowsOfFile } from "./src/rows.ts";
import { NO_FIELDS, useRead, useTurns } from "./use-read.ts";

export const cardParts = genuiExtension((genui) => {
  genui.registerRenderer(FileView, ({ parameters, ...place }) => <InChat {...place}>{(at) => <FileCard {...parameters} {...place} at={at} />}</InChat>);
  genui.registerRenderer(Diff, ({ parameters, ...place }) => <InChat {...place}>{(at) => <DiffCard {...parameters} {...place} at={at} />}</InChat>);
});

type InChatProps = { readonly session: SessionId; readonly conversation: ConversationKey };

/** Also makes its file names links. */
const InChat = ({ session, conversation, children }: InChatProps & { readonly children: (at: Location) => ReactNode }) => (
  <InFolder conversation={conversation} session={session}>
    {(at) => <FileLinks session={session}>{children(at)}</FileLinks>}
  </InFolder>
);

type FrameProps = {
  readonly path: string;
  readonly about?: ReactNode;
  readonly label: string;
  readonly onOpen: (() => void) | undefined;
  readonly children: ReactNode;
};

function Frame({ path, about, label, onOpen, children }: FrameProps) {
  return (
    <section aria-label={path} className={styles.card} data-code-view-card={path}>
      <header>
        <button aria-label={label} disabled={!onOpen} onClick={onOpen} title={path} type="button">
          <FileName path={path} />
        </button>
        <span className={styles.about}>{about}</span>
      </header>
      <div className={styles.cardBody}>{children}</div>
    </section>
  );
}

type CardProps = InChatProps & { readonly at: Location; readonly path: string };

function FileCard({ at, session, conversation, path, from, to }: CardProps & { readonly from?: number; readonly to?: number }) {
  const { t } = useMessages(messages);
  const full = resolvedPath(at.folder, path) ?? path;
  const files = useHeld(Files, { workspace: session, machine: at.machine }, NO_FIELDS);
  const { turns } = useTurns(session, conversation);
  const { value: file, error } = useRead(files, `${turns} ${full}`, (source, ctx) => source.read({ path: full }, ctx));
  const open = useFileLink(full);
  const text = file?.kind === "text" ? file.text : undefined;
  const code = useMemo(() => (text === undefined ? undefined : rowsOfFile(text, from, to)), [text, from, to]);
  const last = code?.rows.at(-1);
  const body = () => {
    if (error !== undefined) return <Note>{error}</Note>;
    if (!file) return <Note>{t("loading")}</Note>;
    if (!code) return <Note>{t(file.size > FILES_TEXT_MAX ? "tooLarge" : "notText")}</Note>;
    if (code.rows.length === 0 && from !== undefined) return <Note>{t("pastEnd", path, from)}</Note>;
    return <Lines code={code} path={path} />;
  };
  return (
    <Frame
      about={from !== undefined && last?.kind === "line" ? t("lineSpan", from, last.new ?? from) : undefined}
      label={t("openFile", path)}
      onOpen={open && (() => open(from))}
      path={path}
    >
      {body()}
    </Frame>
  );
}

function DiffCard({ at, session, conversation, path, commit }: CardProps & { readonly commit?: string }) {
  const { t } = useMessages(messages);
  const vcs = useHeld(Vcs, { session }, NO_FIELDS);
  const { turns } = useTurns(session, conversation);
  const { value: change, error } = useRead(vcs, JSON.stringify([turns, at, path, commit]), (review, ctx) => readChange(review, at, path, commit, ctx));
  if (error !== undefined) return <Note>{error}</Note>;
  if (!change) return <Note>{t("loading")}</Note>;
  if (change.kind === "changed") return <Changed change={change} />;
  return <Note>{change.kind === "noRepository" ? t("noRepository") : t(change.kind, path)}</Note>;
}

function Changed({ change: { root, file, patch, compared } }: { readonly change: Extract<FileChange, { kind: "changed" }> }) {
  const { t } = useMessages(messages);
  const side = useSessionSide();
  const openFile = useFileLink(appendedPath(root, file.path) ?? file.path);
  // The pane compares no single commits: from there the file itself is the way on.
  const isCommit = compared.kind === "commit";
  const openDiff = isCommit ? undefined : () => side?.open(PaneToken, { scope: compared.kind, path: file.path });
  return (
    <Frame
      about={
        <>
          <span>{isCommit ? t("commitChanges", compared.id, compared.title) : t(`${compared.kind}Changes`)}</span>
          <Counts file={file} />
        </>
      }
      label={t(isCommit ? "openFile" : "openDiff", file.path)}
      onOpen={isCommit ? openFile && (() => openFile()) : side && openDiff}
      path={file.path}
    >
      <DiffBody file={file} patch={patch} />
    </Frame>
  );
}
