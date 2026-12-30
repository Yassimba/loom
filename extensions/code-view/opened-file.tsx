// One changed file in the pane: its symbols or its lines, what the agent says about them, and an editor.

import { Markdown } from "@earendil-works/elanor-markdown/react";
import { Button, IconButton, Input, SegmentedControl } from "@earendil-works/elanor-react";
import { appendedPath, type Context, type SessionId } from "@earendil-works/pi-roam/v1";
import { Files } from "@earendil-works/pi-roam/v1/files";
import type { ConversationKey, Location } from "@earendil-works/pi-roam/v1/harness";
import { type ChangedFile, Vcs, type VcsRange } from "@earendil-works/pi-roam/v1/vcs";
import {
  ArrowBackIcon,
  ArrowDownwardIcon,
  ArrowUpwardIcon,
  CloseIcon,
  EditIcon,
  useAction,
  useHeld,
  useMessages,
  usePageSlot,
} from "@earendil-works/pi-roam/v1/web";
import { FilePane } from "@earendil-works/pi-roam/v1/web/files";
import { useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { type FormEvent, useCallback, useMemo, useState } from "react";
import { readPatch } from "./changes.ts";
import styles from "./code-view.module.css";
import { Editor } from "./editor.tsx";
import type { Picked } from "./lines.tsx";
import { Look } from "./look.tsx";
import { messages } from "./messages.ts";
import { TEXT_MAX } from "./own.ts";
import { DraftSlot, ViewSlot } from "./own.web.ts";
import { Counts, DiffBody, FileName, type LineNote, Note } from "./parts.tsx";
import { nameOf } from "./src/rank.ts";
import { diffTextOf, lineLabel, oldTextOf, type Row, rowsOfPatch } from "./src/rows.ts";
import { changedSymbols, hasSymbols } from "./src/symbols.ts";
import { SymbolCounts, Symbols } from "./symbols.tsx";
import { useHelper } from "./use-helper.ts";
import { NO_FIELDS, useRead } from "./use-read.ts";

type OpenedFileProps = {
  readonly session: SessionId;
  readonly conversation: ConversationKey;
  readonly at: Location;
  readonly root: string;
  readonly path: string;
  readonly range: VcsRange | undefined;
  /** None while it is loading, or when it did not change: `missing` says which. */
  readonly file: ChangedFile | undefined;
  readonly missing: string;
  readonly reads: number;
  /** Committed code is history: to change it is a new change. */
  readonly canEdit: boolean;
  readonly onBack: () => void;
  readonly onPrevious: (() => void) | undefined;
  readonly onNext: (() => void) | undefined;
  readonly onSaved: () => void;
};
type Selection = { readonly rows: readonly Row[]; readonly patch: string; readonly start: number; readonly end: number };
type Explained = LineNote & { readonly patch: string };
const SMALL_SCREEN = "(width < 48rem)";

export function OpenedFile(props: OpenedFileProps) {
  const { session, conversation, at, root, path, range, file, missing, reads, onBack, onPrevious, onNext, onSaved } = props;
  const { t } = useMessages(messages);
  const full = appendedPath(root, path) ?? path;
  const vcs = useHeld(Vcs, { session }, NO_FIELDS);
  const helper = useHelper(session);
  const files = useHeld(Files, { workspace: session, machine: at.machine }, NO_FIELDS);
  const action = useAction();
  const key = file && range ? `${range.from} ${range.to} ${reads}` : undefined;
  const { value: patch, error } = useRead(vcs, key, async (review, ctx) => file && range && (await readPatch(review, at, range, file, ctx)));
  const canHaveSymbols = hasSymbols(path) && file?.binary === false;
  const { value: wholePatch } = useRead(vcs, canHaveSymbols ? key : undefined, async (review, ctx) => {
    const read = file && range && (await readPatch(review, at, range, file, ctx, true));
    // Without its end a file would seem to lose what is in there.
    return read && !read.cut && read.text.length <= TEXT_MAX ? read.text : undefined;
  });
  // The same patch keeps its rows, and so what is picked and said in them.
  const whole = useMemo(() => (wholePatch === undefined ? undefined : rowsOfPatch(wholePatch)), [wholePatch]);
  const symbols = useMemo(() => (whole ? changedSymbols(path, whole) : []), [whole, path]);
  const [view, setView] = usePageSlot(ViewSlot, session);
  const isBySymbol = symbols.length > 0 && (view || (matchMedia(SMALL_SCREEN).matches ? "symbols" : "lines")) === "symbols";

  const slot = `${session} ${full}`;
  const [draft, setDraft] = usePageSlot(DraftSlot, slot);
  const [original, setOriginal] = useState<string>();
  const canEdit = props.canEdit && helper !== undefined && files.kind === "ready" && file !== undefined && !file.binary && file.status !== "deleted";
  const readNow = async (ctx: Context) => {
    if (files.kind !== "ready") throw new Error(missing);
    const now = await files.held.plain.read({ path: full }, ctx);
    if (now.kind !== "text") throw new Error(t("notText"));
    if (now.text.length > TEXT_MAX) throw new Error(t("tooLarge"));
    return now.text;
  };
  const edit = () =>
    action.run(async (ctx) => {
      if (vcs.kind !== "ready" || !file || !range) return;
      const [text, before] = await Promise.all([readNow(ctx), readPatch(vcs.held.plain, at, range, file, ctx, true)]);
      if (before.cut) throw new Error(t("tooLarge"));
      setOriginal(oldTextOf(before.text));
      setDraft((kept) => kept ?? { was: text, text });
    });

  const text = patch?.text ?? "";
  const [selection, setSelection] = useState<Selection>();
  // The agent can change the file meanwhile: a pick is of the lines someone saw.
  const onPick = useCallback(
    (rows: readonly Row[], row: number, isShift: boolean) =>
      setSelection((before) => {
        const now = before?.patch === text && before.rows === rows ? before : undefined;
        const isOne = now?.start === now?.end;
        // Again on the only line picked: none.
        if (now && isOne && now.start === row) return undefined;
        // A finger has no Shift: there the second line ends the pick, and a third starts a new one.
        const isEnd = isShift || (isOne && matchMedia("(pointer: coarse)").matches);
        return now && isEnd ? { ...now, end: row } : { rows, patch: text, start: row, end: row };
      }),
    [text],
  );
  const picked = useMemo((): Picked | undefined => {
    if (selection?.patch !== text) return undefined;
    const { rows, start, end } = selection;
    return { rows, from: Math.min(start, end), to: Math.max(start, end) };
  }, [selection, text]);
  const pickedRows = picked?.rows.slice(picked.from, picked.to + 1) ?? [];

  const [explained, setExplained] = useState<Explained>();
  const note = explained?.patch === text ? explained : undefined;
  const explanation = (content: string, isDone: boolean) => <Explanation isDone={isDone} onClose={() => setExplained(undefined)} text={content} />;
  const explain = async (question: string) => {
    if (!helper || !picked) return;
    const place = { rows: picked.rows, row: picked.to, patch: text };
    setExplained({ ...place, content: explanation(t("thinking"), false) });
    setSelection(undefined);
    const answer = await action.overlap((ctx) =>
      helper.explain({ conversation, path, lines: diffTextOf(pickedRows).slice(0, TEXT_MAX), ...(question && { question }) }, ctx),
    );
    const content = explanation(answer.kind === "done" ? answer.value.text : answer.error, true);
    // Unless another question took its place, or it was closed.
    setExplained((now) => (now?.rows === place.rows && now.row === place.row ? { ...place, content } : now));
  };

  const isEditing = draft !== null && original !== undefined;
  const canPick = helper ? onPick : undefined;
  const body = () => {
    if (!file || !range) return <Note>{missing}</Note>;
    if (error !== undefined) return <Note>{error}</Note>;
    if (!patch) return <Note>{t("loading")}</Note>;
    return (
      <div className={styles.diff}>
        <Look conversation={conversation} path={path} root={root} session={session}>
          {isBySymbol && whole ? (
            <Symbols changes={symbols} code={whole} note={note} onPick={canPick} path={path} picked={picked} />
          ) : (
            <DiffBody file={file} note={note} patch={patch} picked={picked} {...(canPick && { onPick: canPick })} />
          )}
        </Look>
      </div>
    );
  };
  return (
    <>
      <div className={styles.head}>
        <IconButton aria-label={t("back")} className={styles.back} hierarchy="tertiary" onClick={onBack} title={t("back")}>
          <ArrowBackIcon />
        </IconButton>
        <OpenFile at={at} path={path} root={root} />
        {file ? <Counts file={file} /> : null}
        {canEdit && !isEditing ? (
          <IconButton aria-label={t("edit")} disabled={action.pending} hierarchy="tertiary" onClick={() => void edit()} title={t("edit")}>
            <EditIcon />
          </IconButton>
        ) : null}
        <IconButton aria-label={t("previous")} disabled={!onPrevious} hierarchy="tertiary" onClick={onPrevious} title={t("previous")}>
          <ArrowUpwardIcon />
        </IconButton>
        <IconButton aria-label={t("next")} disabled={!onNext} hierarchy="tertiary" onClick={onNext} title={t("next")}>
          <ArrowDownwardIcon />
        </IconButton>
      </div>
      {isEditing ? (
        <Editor
          draft={draft}
          onDone={() => {
            setOriginal(undefined);
            onSaved();
          }}
          original={original}
          path={path}
          reread={readNow}
          save={async (now, ctx) => {
            if (!helper) throw new Error(missing);
            return (await helper.save({ conversation, path, ...now }, ctx)).kind;
          }}
          slot={slot}
        />
      ) : (
        <>
          {symbols.length > 0 ? (
            <div className={styles.views}>
              <SymbolCounts changes={symbols} />
              <SegmentedControl.Root
                aria-label={t("howToShow")}
                onValueChange={([next]: readonly string[]) => {
                  if (!next) return;
                  setView(next as "symbols" | "lines");
                  setSelection(undefined);
                }}
                value={[isBySymbol ? "symbols" : "lines"]}
              >
                <SegmentedControl.Item value="symbols">{t("symbols")}</SegmentedControl.Item>
                <SegmentedControl.Item value="lines">{t("lineByLine")}</SegmentedControl.Item>
              </SegmentedControl.Root>
            </div>
          ) : null}
          {action.error === undefined ? null : <Note>{action.error}</Note>}
          {draft && draft.text !== draft.was ? <Kept onDrop={() => setDraft(null)} onEdit={canEdit ? () => void edit() : undefined} text={draft.text} /> : null}
          {body()}
          {pickedRows.length > 0 ? <Asking key={text} onAsk={(question) => void explain(question)} where={lineLabel(nameOf(path), pickedRows)} /> : null}
        </>
      )}
    </>
  );
}

type KeptProps = { readonly text: string; readonly onEdit: (() => void) | undefined; readonly onDrop: () => void };

/** What someone typed and left. When the file can't be edited any more, for example because the agent committed it, the text can still be copied. */
function Kept({ text, onEdit, onDrop }: KeptProps) {
  const { t } = useMessages(messages);
  return (
    <div className={styles.kept}>
      <span>{t("unsaved")}</span>
      <Button hierarchy="secondary" onClick={onDrop}>
        {t("dropEdits")}
      </Button>
      {onEdit ? (
        <Button onClick={onEdit}>{t("continueEditing")}</Button>
      ) : (
        <details>
          <summary>{t("showEdits")}</summary>
          <pre className={styles.command}>{text}</pre>
        </details>
      )}
    </div>
  );
}

function Asking({ where, onAsk }: { readonly where: string; readonly onAsk: (question: string) => void }) {
  const { t } = useMessages(messages);
  const [question, setQuestion] = useState("");
  const send = (event: FormEvent) => {
    event.preventDefault();
    onAsk(question.trim());
  };
  return (
    <form className={styles.ask} onSubmit={send}>
      <div className={styles.asked}>
        <span>{where}</span>
        <Input aria-label={t("askAbout")} maxLength={4000} onChange={(event) => setQuestion(event.target.value)} placeholder={t("askAbout")} value={question} />
      </div>
      <Button type="submit">{t("explain")}</Button>
    </form>
  );
}

function Explanation({ text, isDone, onClose }: { readonly text: string; readonly isDone: boolean; readonly onClose: () => void }) {
  const { t } = useMessages(messages);
  return (
    <div aria-busy={!isDone} className={styles.explanation} data-code-view-explanation="" role="status">
      {isDone ? <Markdown text={text} /> : <Note>{text}</Note>}
      <IconButton aria-label={t("close")} hierarchy="tertiary" onClick={onClose} title={t("close")}>
        <CloseIcon />
      </IconButton>
    </div>
  );
}

/** Opens files in Pi's own file pane, where a next one takes the place of the last. */
export function useOpenFile(at: Location, root: string) {
  const side = useSessionSide();
  return (path: string) => {
    const full = appendedPath(root, path);
    if (full !== undefined) side?.open(FilePane, { machine: at.machine, path: full }, { pending: true });
  };
}

function OpenFile({ at, root, path }: { readonly at: Location; readonly root: string; readonly path: string }) {
  const { t } = useMessages(messages);
  const open = useOpenFile(at, root);
  return (
    <button aria-label={t("openFile", path)} className={styles.title} onClick={() => open(path)} title={path} type="button">
      <FileName path={path} />
    </button>
  );
}
