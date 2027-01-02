import { Button, Composer as Field } from "@earendil-works/elanor-react";
import { invalid, type MessageData, type SessionId, uuidv7 } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { MentionWhere } from "@earendil-works/pi-roam/v1/mentions";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import { useHeld, useMe, useMessages, useNarrowViewport, usePeople } from "@earendil-works/pi-roam/v1/web";
import { useMainConversation } from "@earendil-works/pi-roam/v1/web/sessions";
import { Composer, type ComposerHandle, type ComposerProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { type KeyboardEvent, type RefObject, useEffect, useEffectEvent, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import styles from "./annotate.module.css";
import { COMMENT_MAX } from "./contract.ts";
import { messages } from "./messages.ts";
import { type Box, besideChat, placePanel, visibleView } from "./place.ts";
import { commentIn, type Mention, mentionsIn, receivers } from "./receivers.ts";

export type CommentPanelProps = {
  readonly kind: "new" | "edit";
  readonly id: string;
  readonly session: SessionId;
  readonly conversation: ConversationKey;
  readonly annotated: string;
  /** What stands above the comment when it goes to people. */
  readonly quote: string;
  /** The whole thing and the parts that lead to the one that was annotated. */
  readonly path: readonly string[] | undefined;
  /** Which of `path` the comment is about. */
  readonly level: number;
  readonly setLevel: (level: number) => void;
  readonly comment: string;
  readonly near: () => Box;
  readonly chat: () => Box | undefined;
  /** `mentions`: what the comment tags, such as a file. The comment itself is only text. */
  readonly save: (comment: string, mentions: readonly Mention[]) => void;
  /** After the comment went to people. */
  readonly sent: () => void;
  readonly remove: () => void;
  readonly close: () => void;
};

const NOTHING = [] as const;
const SLOTS: ComposerProps["slots"] = ["suggestions"];
const TEXT = "[contenteditable]";

const refused = (message: MessageData) => invalid("args", "annotate-anything: the comment was not sent", { message });

type Keys = { readonly escape: () => void; readonly enter: () => void };

export function CommentPanel(props: CommentPanelProps) {
  const { kind, session, conversation, annotated, path, level, setLevel, near, chat } = props;
  const { t } = useMessages(messages);
  const narrow = useNarrowViewport();
  const [where] = useState<MentionWhere>({ workspace: session, session, conversation });
  const [isSending, setSending] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const field = useRef<ComposerHandle>(null);
  const keys = useRef<Keys>(null);
  const promised = useRef(false);
  const ask = useAsk(session, conversation);
  const others = useOthers(session);
  const focus = () => panel.current?.querySelector<HTMLElement>(TEXT)?.focus({ preventScroll: true });

  const place = useEffectEvent(() => {
    const element = panel.current;
    if (element === null) return;
    const size = { width: element.offsetWidth, height: element.offsetHeight };
    const { left, top } = placePanel(near(), size, narrow ? visibleView() : besideChat(visibleView(), chat(), size), narrow);
    element.style.left = `${left}px`;
    element.style.top = `${top}px`;
  });
  const start = useEffectEvent(() => {
    if (props.comment !== "") field.current?.fill(props.comment);
    place();
    // In a layout effect, because iOS opens the keyboard only for focus during the press.
    focus();
  });
  useLayoutEffect(() => {
    const element = panel.current;
    if (element === null) return;
    start();
    const resized = new ResizeObserver(() => place());
    resized.observe(element);
    const moved = () => place();
    const view = window.visualViewport;
    view?.addEventListener("resize", moved);
    view?.addEventListener("scroll", moved);
    window.addEventListener("resize", moved);
    return () => {
      resized.disconnect();
      view?.removeEventListener("resize", moved);
      view?.removeEventListener("scroll", moved);
      window.removeEventListener("resize", moved);
    };
  }, []);

  const send: ComposerProps["send"] = async (parts, _how, ctx) => {
    if (ask !== undefined && receivers(parts, session).length > 0) {
      // Sending makes a typed name a mention. The button still said that the comment goes to Pi.
      if (!promised.current) throw refused(messages.message("pressAgain"));
      setSending(true);
      try {
        await ask.submit({ parts: [props.quote, ...parts], whenBusy: "steer", to: "people", requestId: uuidv7() }, ctx);
      } finally {
        setSending(false);
      }
      return props.sent();
    }
    const comment = commentIn(parts).trim();
    if (comment.length > COMMENT_MAX) throw refused(messages.message("commentTooLong", COMMENT_MAX));
    props.save(comment, mentionsIn(parts));
  };
  /** Pi keeps an unsent text for later, but this panel never opens again. */
  const leaving = (then: () => void) => () => {
    field.current?.fill("");
    then();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    event.stopPropagation();
    if (event.nativeEvent.isComposing) return;
    // An open list of people takes Escape first. A held key must not also be the second press.
    if (event.key === "Escape" && !event.defaultPrevented) {
      event.preventDefault();
      if (!event.repeat) keys.current?.escape();
    } else if (event.key === "Enter" && !event.shiftKey && event.target instanceof Element && event.target.closest(TEXT)) {
      if (event.metaKey || event.ctrlKey || !matchMedia("(pointer: coarse)").matches) keys.current?.enter();
    }
  };
  return (
    <div
      aria-label={t(kind === "new" ? "newAnnotation" : "editAnnotation")}
      className={`${styles.card} ${styles.float} ${styles.panel}`}
      data-annotate-panel={kind}
      data-narrow={narrow ? "" : undefined}
      onKeyDown={onKeyDown}
      ref={panel}
      role="dialog"
    >
      {/* A reminder of what the comment is about: the passage itself is marked in the conversation. */}
      {path === undefined ? (
        <blockquote className={styles.quote}>{annotated}</blockquote>
      ) : (
        // biome-ignore lint/a11y/useSemanticElements: a fieldset can't be laid out as a line of text.
        <div aria-label={t("whichPart")} className={styles.path} data-annotate-path="" role="group">
          {path.map((name, at) => (
            <button
              aria-pressed={at === level}
              // Two steps can have the same name.
              // biome-ignore lint/suspicious/noArrayIndexKey: the steps never change place.
              key={at}
              onClick={() => {
                setLevel(at);
                focus();
              }}
              title={name}
              type="button"
            >
              {name}
            </button>
          ))}
        </div>
      )}
      <Composer
        draft={`${session}/${conversation}/annotate/${props.id}`}
        footer={
          <Actions
            canAsk={ask !== undefined}
            close={leaving(props.close)}
            comment={props.comment}
            isSending={isSending}
            keys={keys}
            kind={kind}
            panel={panel}
            promised={promised}
            remove={leaving(props.remove)}
            saveEmpty={() => props.save("", NOTHING)}
            session={session}
          />
        }
        placeholder={t(ask !== undefined && others ? "commentOrAsk" : "commentHint")}
        ref={field}
        send={send}
        slots={SLOTS}
        where={where}
      />
    </div>
  );
}

/** People talk to each other only in the main conversation, not in a subagent's. */
function useAsk(session: SessionId, conversation: ConversationKey) {
  const main = useMainConversation(session);
  const feed = useHeld(AgentConversation, { session, conversation }, NOTHING);
  return main.kind === "ready" && main.main === conversation && feed.kind === "ready" ? feed.held.can.send : undefined;
}

function useOthers(session: SessionId): boolean {
  const me = useMe();
  const people = usePeople(session);
  return people.kind === "ready" && people.rows.some(({ party }) => party.kind === "person" && me?.kind === "person" && party.person !== me.person);
}

type ActionsProps = Pick<CommentPanelProps, "kind" | "comment" | "session" | "remove" | "close"> & {
  readonly canAsk: boolean;
  readonly isSending: boolean;
  /** Pi's message box sends nothing when it is empty, but a comment may be. */
  readonly saveEmpty: () => void;
  readonly panel: RefObject<HTMLElement | null>;
  readonly keys: RefObject<Keys | null>;
  /** Whether the button says that the comment goes to people. */
  readonly promised: RefObject<boolean>;
};

/** Inside the message box, which knows what is written. */
function Actions({ kind, comment, session, canAsk, isSending, saveEmpty, panel, keys, promised, remove, close }: ActionsProps) {
  const { t } = useMessages(messages);
  const { submit } = Field.useActions<Mention & { readonly id: string }>();
  const text = Field.useValue<Mention & { readonly id: string }, string>(commentIn);
  const to = Field.useValue<Mention & { readonly id: string }, string>((value) => (canAsk ? JSON.stringify(receivers(value, session)) : "[]"));
  const names: readonly string[] = JSON.parse(to);
  const isToPeople = names.length > 0;
  const [discarding, setDiscarding] = useState<string>();
  const isDiscarding = discarding === text;
  const changed = text.trim() !== comment;
  const save = () => (text.trim() === "" ? saveEmpty() : submit());
  const cancel = () => (changed && !isDiscarding ? setDiscarding(text) : close());
  useImperativeHandle(keys, () => ({
    escape: cancel,
    enter: () => {
      if (text.trim() === "" && !isSending) saveEmpty();
    },
  }));
  useLayoutEffect(() => {
    promised.current = isToPeople;
  }, [promised, isToPeople]);

  const pressed = useEffectEvent((event: MouseEvent) => {
    const { target } = event;
    if (isSending || !(target instanceof Element) || panel.current?.contains(target) || target.closest("[data-suggestions]") || !target.isConnected) return;
    if (!changed) close();
    // A press beside the panel must not send anything to people.
    else if (isToPeople) setDiscarding(text);
    else save();
  });
  useEffect(() => {
    const listener = (event: MouseEvent) => pressed(event);
    document.addEventListener("click", listener, true);
    return () => document.removeEventListener("click", listener, true);
  }, []);

  return (
    <div className={styles.foot}>
      {isDiscarding ? <output className={styles.note}>{t("discardAsk")}</output> : null}
      <div className={styles.actions}>
        {kind === "edit" ? (
          <Button className={`${styles.quiet} ${styles.remove}`} data-annotate-remove="" hierarchy="tertiary" onClick={remove}>
            {t("remove")}
          </Button>
        ) : null}
        <Button
          className={isDiscarding ? styles.discard : styles.quiet}
          data-annotate-cancel=""
          hierarchy="tertiary"
          // The second press of a double click must not throw the comment away.
          onClick={(event) => event.detail < 2 && cancel()}
        >
          {t(isDiscarding ? "discard" : "cancel")}
        </Button>
        <Button data-annotate-save="" disabled={isSending} hierarchy="primary" onClick={save}>
          {isToPeople ? t("sendTo", names) : t(kind === "new" ? "add" : "save")}
        </Button>
      </div>
    </div>
  );
}
