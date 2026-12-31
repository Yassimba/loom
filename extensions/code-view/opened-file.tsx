// One changed file in the pane: its symbols or its lines, what the agent says about them, and an editor.

import { Markdown } from "@earendil-works/elanor-markdown/react";
import { Button, IconButton, SegmentedControl } from "@earendil-works/elanor-react";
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
import { type ReactNode, useCallback, useId, useMemo, useState } from "react";
import { readPatch } from "./changes.ts";
import styles from "./code-view.module.css";
import { type Comments, type FileThread, SendButton, ThreadCard, Write } from "./comments.tsx";
import { Editor } from "./editor.tsx";
import type { Picked, Picker } from "./lines.tsx";
import { Look } from "./look.tsx";
import { messages } from "./messages.ts";
import { TEXT_MAX } from "./own.ts";
import { DraftSlot, ViewSlot } from "./own.web.ts";
import { Counts, DiffBody, Note, PATCH_MAX, ReadIcon } from "./parts.tsx";
import { folderOf, nameOf } from "./src/rank.ts";
import { diffTextOf, lineSpan, oldTextOf, type Row, rowsOfPatch } from "./src/rows.ts";
import { changedSymbols, hasSymbols } from "./src/symbols.ts";
import { placeOf, rowOfPlace } from "./src/threads.ts";
import { Symbols } from "./symbols.tsx";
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
  readonly comments: Comments;
  readonly isRead: boolean;
  /** `patch`: what is shown of it now. */
  readonly onRead: (patch: string) => void;
};
type Selection = { readonly rows: readonly Row[]; readonly patch: string; readonly start: number; readonly end: number; readonly isDragging?: boolean };
type Explained = { readonly rows: readonly Row[]; readonly row: number; readonly patch: string; readonly content: ReactNode };
const SMALL_SCREEN = "(width < 48rem)";
/** Room for two columns of code, in pixels. */
const SPLIT_MIN = 600;
const NO_THREADS: readonly FileThread[] = [];

export function OpenedFile(props: OpenedFileProps) {
  const { session, conversation, at, root, path, range, file, missing, reads, onBack, onPrevious, onNext, onSaved, comments, isRead, onRead } = props;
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
  const [room, canSplit] = useRoom(SPLIT_MIN);
  const views = [...(symbols.length > 0 ? ["symbols" as const] : []), "lines" as const, ...(canSplit ? ["split" as const] : [])];
  const wanted = view || (matchMedia(SMALL_SCREEN).matches ? "symbols" : "lines");
  const shown = views.find((each) => each === wanted) ?? "lines";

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
  const onDrag = useCallback(
    (rows: readonly Row[], start: number, end: number, isDone: boolean) => setSelection({ rows, patch: text, start, end, isDragging: !isDone }),
    [text],
  );

  const [explained, setExplained] = useState<Explained>();
  const explanation = (content: string, isDone: boolean) => <Explanation isDone={isDone} onClose={() => setExplained(undefined)} text={content} />;
  const explain = async (picked: Picked, question: string) => {
    if (!helper) return;
    const place = { rows: picked.rows, row: picked.to, patch: text };
    setExplained({ ...place, content: explanation(t("thinking"), false) });
    setSelection(undefined);
    const answer = await action.overlap((ctx) =>
      helper.explain({ conversation, path, lines: diffTextOf(rowsOf(picked)).slice(0, TEXT_MAX), ...(question && { question }) }, ctx),
    );
    const content = explanation(answer.kind === "done" ? answer.value.text : answer.error, true);
    // Unless another question took its place, or it was closed.
    setExplained((now) => (now?.rows === place.rows && now.row === place.row ? { ...place, content } : now));
  };

  const isEditing = draft !== null && original !== undefined;
  const threads = comments.threads.get(path) ?? NO_THREADS;
  const allRows = useMemo(() => (threads.length > 0 && text.length <= PATCH_MAX ? rowsOfPatch(text).rows : []), [text, threads.length]);
  const isShown = ({ start }: FileThread) => rowOfPlace((shown === "symbols" && whole ? whole : { rows: allRows }).rows, start.anchor) !== undefined;
  const under = (rows: readonly Row[]) => {
    const notes = new Map<number, ReactNode[]>();
    const add = (row: number, note: ReactNode) => notes.set(row, [...(notes.get(row) ?? []), note]);
    for (const thread of threads) {
      const row = rowOfPlace(rows, thread.start.anchor);
      if (row !== undefined) add(row, <ThreadCard comments={comments} key={thread.start.comment} thread={thread} />);
    }
    if (explained?.patch === text && explained.rows === rows) add(explained.row, <div key="explained">{explained.content}</div>);
    if (picked?.rows === rows && !selection?.isDragging) add(picked.to, writing(picked));
    return notes;
  };
  const writing = (picked: Picked) => {
    const place = placeOf(rowsOf(picked));
    const isTouch = picked.from === picked.to && matchMedia("(pointer: coarse)").matches;
    const span = lineSpan(rowsOf(picked));
    const label = span ? t("lineSpan", ...span) : t("removed");
    return (
      <Write
        key="write"
        label={isTouch ? `${label} · ${t("dragForMore")}` : label}
        onClose={() => setSelection(undefined)}
        onSave={async (body) => place !== undefined && range !== undefined && (await comments.add({ path, range, ...place }, body))}
        placeholder={t("askOrComment")}
        saveLabel={t("comment")}
        slot={slot}
      >
        {(question, clear) => (
          <Button
            hierarchy="secondary"
            onClick={() => {
              clear();
              void explain(picked, question);
            }}
          >
            {t(question ? "ask" : "explain")}
          </Button>
        )}
      </Write>
    );
  };
  const picker: Picker | undefined = helper && { picked, onPick, onDrag, under };
  const body = () => {
    if (!file || !range) return <Note>{missing}</Note>;
    if (error !== undefined) return <Note>{error}</Note>;
    if (!patch) return <Note>{t("loading")}</Note>;
    return (
      <div className={styles.diff}>
        {threads
          .filter((each) => !isShown(each))
          .map((each) => (
            <ThreadCard comments={comments} isApart key={each.start.comment} thread={each} />
          ))}
        <Look conversation={conversation} path={path} root={root} session={session}>
          {shown === "symbols" && whole ? (
            <Symbols changes={symbols} code={whole} path={path} picker={picker} places={threads.map(({ start }) => start.anchor)} />
          ) : (
            <DiffBody file={file} isSplit={shown === "split"} patch={patch} picker={picker} />
          )}
        </Look>
      </div>
    );
  };
  return (
    <>
      <div className={styles.top} ref={room}>
        <div className={styles.head}>
          <IconButton aria-label={t("back")} className={styles.back} hierarchy="tertiary" onClick={onBack} title={t("back")}>
            <ArrowBackIcon />
          </IconButton>
          <OpenFile at={at} file={file} path={path} root={root} />
          {isEditing ? null : (
            <span className={styles.sendHere}>
              <SendButton comments={comments} />
            </span>
          )}
          {canEdit && !isEditing ? (
            <IconButton aria-label={t("edit")} disabled={action.pending} hierarchy="tertiary" onClick={() => void edit()} title={t("edit")}>
              <EditIcon />
            </IconButton>
          ) : null}
        </div>
        {isEditing ? null : (
          <div className={styles.tools}>
            {views.length > 1 ? (
              <SegmentedControl.Root
                aria-label={t("howToShow")}
                onValueChange={([next]: readonly string[]) => {
                  if (!next) return;
                  setView(next as typeof shown);
                  setSelection(undefined);
                }}
                value={[shown]}
              >
                {views.map((each) => (
                  <SegmentedControl.Item key={each} value={each}>
                    {t(each)}
                  </SegmentedControl.Item>
                ))}
              </SegmentedControl.Root>
            ) : null}
            <div className={styles.move}>
              <IconButton aria-label={t("previous")} disabled={!onPrevious} hierarchy="tertiary" onClick={onPrevious} title={t("previous")}>
                <ArrowUpwardIcon />
              </IconButton>
              <IconButton aria-label={t("next")} disabled={!onNext} hierarchy="tertiary" onClick={onNext} title={t("next")}>
                <ArrowDownwardIcon />
              </IconButton>
              {patch && file ? (
                <Button
                  aria-pressed={isRead}
                  density="compact"
                  hierarchy="secondary"
                  iconStart={<ReadIcon isRead={isRead} />}
                  onClick={() => onRead(text)}
                  title={t(isRead ? "read" : "readAndNext")}
                >
                  {t("read")}
                </Button>
              ) : null}
            </div>
          </div>
        )}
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
          {comments.error === undefined ? null : <Note>{comments.error}</Note>}
          {action.error === undefined ? null : <Note>{action.error}</Note>}
          {draft && draft.text !== draft.was ? <Kept onDrop={() => setDraft(null)} onEdit={canEdit ? () => void edit() : undefined} text={draft.text} /> : null}
          {body()}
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

const rowsOf = ({ rows, from, to }: Picked) => rows.slice(from, to + 1);

/** Whether the element that takes the ref is at least this wide. */
function useRoom(min: number) {
  const [hasRoom, setRoom] = useState(false);
  const ref = useCallback(
    (element: HTMLElement | null) => {
      if (!element) return;
      const watcher = new ResizeObserver(() => setRoom(element.clientWidth >= min));
      watcher.observe(element);
      return () => watcher.disconnect();
    },
    [min],
  );
  return [ref, hasRoom] as const;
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

type OpenFileProps = { readonly at: Location; readonly root: string; readonly path: string; readonly file: ChangedFile | undefined };

/** The name has a line of its own, so that a long folder never cuts it off. */
function OpenFile({ at, root, path, file }: OpenFileProps) {
  const { t } = useMessages(messages);
  const open = useOpenFile(at, root);
  const about = useId();
  return (
    <button aria-describedby={about} aria-label={t("openFile", path)} className={styles.title} onClick={() => open(path)} title={path} type="button">
      <b>{nameOf(path)}</b>
      <span id={about}>
        {file ? <Counts file={file} /> : null}
        <small>{folderOf(path)}</small>
      </span>
    </button>
  );
}
