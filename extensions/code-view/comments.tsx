// Comments under lines. They are those of Pi's own review: its Changes pane shows them too, and its Send gives them to the agent.

import { Markdown } from "@earendil-works/elanor-markdown/react";
import { Button, IconButton, TextArea } from "@earendil-works/elanor-react";
import { type Context, type SessionId, uuidv7 } from "@earendil-works/pi-roam/v1";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import { COMMENT_MAX, type Comment, type NewAnchor, Vcs } from "@earendil-works/pi-roam/v1/vcs";
import { ChatBubbleIcon, CloseIcon, useAction, useHeld, useMe, useMessages, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { TimeAgo } from "@earendil-works/pi-roam/v1/web/sessions";
import { type KeyboardEvent, type ReactNode, useMemo, useState } from "react";
import styles from "./code-view.module.css";
import { messages } from "./messages.ts";
import { WordsSlot } from "./own.web.ts";
import { Note } from "./parts.tsx";
import { type Thread, threadsOf } from "./src/threads.ts";

const COMMENTS = ["comments"] as const;
export type FileThread = Thread<Comment>;
export type Comments = ReturnType<typeof useComments>;

/** The comments on the files of a repository. */
export function useComments(session: SessionId, at: Location, root: string) {
  const review = useHeld(Vcs, { session }, COMMENTS);
  const action = useAction();
  const me = useMe();
  const isMine = ({ author }: Comment) => me?.kind === "person" && author.kind === "person" && author.person === me.person;
  const rows = review.kind === "ready" ? review.held.data.comments.rows : undefined;
  const threads = useMemo(() => {
    const own = threadsOf(rows ?? []).filter(({ start: { anchor } }) => anchor.machine === at.machine && anchor.root === root);
    return Map.groupBy(own, ({ start }) => start.anchor.path);
  }, [rows, at.machine, root]);
  const vcs = review.kind === "ready" ? review.held.plain : undefined;
  return {
    threads,
    isMine,
    error: action.error,
    isPending: action.pending,
    drafts: (rows ?? []).filter((each) => each.state === "draft" && isMine(each)).length,
    /** Answers whether it was done. What went wrong is in `error`. */
    add: async (anchor: NewAnchor, body: string) => (await action.run(async (ctx) => vcs?.comment({ at, anchor, body }, ctx))).kind === "done",
    send: () => action.run(async (ctx) => vcs?.send({ requestId: uuidv7() }, ctx)),
    vcs,
  };
}

export function CommentCount({ count }: { readonly count: number }) {
  const { t } = useMessages(messages);
  if (count === 0) return null;
  return (
    <span className={styles.commentCount} title={t("comments", count)}>
      <ChatBubbleIcon />
      {count}
    </span>
  );
}

/** Comments wait until they are all sent at once, as one message to the agent. */
export function SendButton({ comments }: { readonly comments: Comments }) {
  const { t } = useMessages(messages);
  if (comments.drafts === 0) return null;
  const label = t("sendComments", comments.drafts);
  return (
    <Button aria-label={label} density="compact" disabled={comments.isPending} onClick={() => void comments.send()} title={label}>
      {t("send", comments.drafts)}
    </Button>
  );
}

/** The same below the list, where there is room to say what it is for. */
export function SendComments({ comments }: { readonly comments: Comments }) {
  const { t } = useMessages(messages);
  if (comments.drafts === 0 && comments.error === undefined) return null;
  return (
    <div className={styles.send}>
      <span role="status">{comments.error ?? t("notSent")}</span>
      <SendButton comments={comments} />
    </div>
  );
}

type WriteProps = {
  /** Where the text is kept until it is used, also while the pane is closed. */
  readonly slot: string;
  readonly label: string;
  readonly placeholder: string;
  readonly onSave: (text: string) => Promise<boolean>;
  readonly saveLabel: string;
  readonly onClose: () => void;
  /** More to do with the text. */
  readonly children?: (text: string, clear: () => void) => ReactNode;
};

/** Opened under the last line on the screen, the field would be out of sight. */
const bringIntoView = (form: HTMLFormElement | null) => form?.scrollIntoView({ block: "nearest" });

/** A field to write in under some lines. */
export function Write({ slot, label, placeholder, onSave, saveLabel, onClose, children }: WriteProps) {
  const { t } = useMessages(messages);
  const [text, setText] = usePageSlot(WordsSlot, slot);
  const [isSaving, setSaving] = useState(false);
  const words = text.trim();
  const save = async () => {
    if (!words || isSaving) return;
    setSaving(true);
    const isSaved = await onSave(words);
    setSaving(false);
    if (!isSaved) return;
    setText("");
    onClose();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") onClose();
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) void save();
  };
  return (
    <form
      className={styles.write}
      data-code-view-write=""
      ref={bringIntoView}
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <header>
        <span>{label}</span>
        <IconButton aria-label={t("close")} hierarchy="tertiary" onClick={onClose} title={t("close")}>
          <CloseIcon />
        </IconButton>
      </header>
      <TextArea
        aria-label={placeholder}
        // On a phone the keyboard would cover the lines that someone is still picking.
        autoFocus={matchMedia("(pointer: fine)").matches}
        maxLength={COMMENT_MAX}
        onKeyDown={onKeyDown}
        onValueChange={(value: string) => setText(value)}
        placeholder={placeholder}
        value={text}
      />
      <div className={styles.actions}>
        {children?.(words, () => setText(""))}
        <Button disabled={!words || isSaving} type="submit">
          {saveLabel}
        </Button>
      </div>
    </form>
  );
}

type ThreadCardProps = {
  readonly thread: FileThread;
  readonly comments: Comments;
  /** Its lines are not in the change any more: says which they were. */
  readonly isApart?: boolean;
};

export function ThreadCard({ thread: { start, replies }, comments: { isMine, vcs }, isApart = false }: ThreadCardProps) {
  const { t } = useMessages(messages);
  const action = useAction();
  const [isReplying, setReplying] = useState(false);
  const isResolved = start.state === "resolved";
  const run = (what: (review: NonNullable<typeof vcs>, ctx: Context) => Promise<unknown>) => action.run(async (ctx) => vcs && (await what(vcs, ctx)));
  const { comment, anchor } = start;
  const by = (each: Comment) => (
    <span>
      <b>{each.author.kind === "agent" ? t("agent") : isMine(each) ? t("you") : each.authorName}</b> <TimeAgo at={each.at} />
    </span>
  );
  return (
    <details className={styles.thread} data-code-view-thread="" open={!isResolved}>
      <summary>
        <ChatBubbleIcon />
        {by(start)}
        {isApart ? <span>{t("lineSpan", anchor.line, anchor.endLine)}</span> : null}
        {start.state === "open" ? null : <span>{t(isResolved ? "resolved" : "draft")}</span>}
      </summary>
      {isApart ? <pre className={styles.command}>{anchor.quote.join("\n")}</pre> : null}
      {[start, ...replies].map((each) => (
        <article key={each.comment}>
          {each === start ? null : <small>{by(each)}</small>}
          <Markdown text={each.body} />
        </article>
      ))}
      {action.error === undefined ? null : <Note>{action.error}</Note>}
      {isReplying ? (
        <Write
          label={t("reply")}
          onClose={() => setReplying(false)}
          onSave={async (body) => (await run((review, ctx) => review.reply({ comment, body }, ctx))).kind === "done"}
          placeholder={t("reply")}
          saveLabel={t("comment")}
          slot={comment}
        />
      ) : (
        <div className={styles.actions}>
          {isMine(start) ? (
            <Button disabled={action.pending} hierarchy="tertiary" onClick={() => void run((review, ctx) => review.remove({ comment }, ctx))}>
              {t("remove")}
            </Button>
          ) : null}
          {start.state === "draft" ? null : (
            <>
              <Button
                disabled={action.pending}
                hierarchy="tertiary"
                onClick={() => void run((review, ctx) => review.resolve({ comment, resolved: !isResolved }, ctx))}
              >
                {t(isResolved ? "reopen" : "resolve")}
              </Button>
              <Button hierarchy="secondary" onClick={() => setReplying(true)}>
                {t("reply")}
              </Button>
            </>
          )}
        </div>
      )}
    </details>
  );
}
