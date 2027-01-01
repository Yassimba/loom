// The field gets focus in a layout effect, because iOS opens the keyboard only for focus during the press.

import { Button, TextArea } from "@earendil-works/elanor-react";
import { useMessages, useNarrowViewport } from "@earendil-works/pi-roam/v1/web";
import { type KeyboardEvent, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import styles from "./annotate.module.css";
import { COMMENT_MAX } from "./contract.ts";
import { messages } from "./messages.ts";
import { type Box, besideChat, placePanel, visibleView } from "./place.ts";

export type CommentPanelProps = {
  readonly kind: "new" | "edit";
  readonly annotated: string;
  /** The whole thing and the parts that lead to the one that was annotated. */
  readonly path: readonly string[] | undefined;
  /** Which of `path` the comment is about. */
  readonly level: number;
  readonly setLevel: (level: number) => void;
  readonly comment: string;
  readonly near: () => Box;
  readonly chat: () => Box | undefined;
  readonly save: (comment: string) => void;
  readonly remove: () => void;
  readonly close: () => void;
};

export function CommentPanel(props: CommentPanelProps) {
  const { kind, annotated, path, level, setLevel, near, chat } = props;
  const { t } = useMessages(messages);
  const narrow = useNarrowViewport();
  const [comment, setComment] = useState(props.comment);
  const [discarding, setDiscarding] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const changed = comment.trim() !== props.comment;
  const save = () => props.save(comment.trim());
  const cancel = () => {
    if (changed && !discarding) setDiscarding(true);
    else props.close();
  };

  const place = useEffectEvent(() => {
    const element = panel.current;
    if (element === null) return;
    const size = { width: element.offsetWidth, height: element.offsetHeight };
    const { left, top } = placePanel(near(), size, narrow ? visibleView() : besideChat(visibleView(), chat(), size), narrow);
    element.style.left = `${left}px`;
    element.style.top = `${top}px`;
  });
  useLayoutEffect(() => {
    const element = panel.current;
    const area = field.current;
    if (element === null || area === null) return;
    place();
    area.focus({ preventScroll: true });
    area.setSelectionRange(area.value.length, area.value.length);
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

  const pressed = useEffectEvent((event: MouseEvent) => {
    if (event.target instanceof Node && panel.current?.contains(event.target)) return;
    if (changed) save();
    else props.close();
  });
  useEffect(() => {
    const listener = (event: MouseEvent) => pressed(event);
    document.addEventListener("click", listener, true);
    return () => document.removeEventListener("click", listener, true);
  }, []);

  const onKeyDown = (event: KeyboardEvent) => {
    event.stopPropagation();
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      // A held key must not also be the second press.
      if (!event.repeat) cancel();
    } else if (event.key === "Enter" && event.target === field.current && !event.shiftKey) {
      if (!event.metaKey && !event.ctrlKey && matchMedia("(pointer: coarse)").matches) return;
      event.preventDefault();
      save();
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
                field.current?.focus({ preventScroll: true });
              }}
              title={name}
              type="button"
            >
              {name}
            </button>
          ))}
        </div>
      )}
      <TextArea
        aria-label={t("comment")}
        className={styles.field}
        maxLength={COMMENT_MAX}
        onValueChange={(value) => {
          setComment(value);
          setDiscarding(false);
        }}
        placeholder={t("commentHint")}
        ref={field}
        rows={2}
        value={comment}
      />
      {discarding ? <output className={styles.note}>{t("discardAsk")}</output> : null}
      <div className={styles.actions}>
        {kind === "edit" ? (
          <Button className={`${styles.quiet} ${styles.remove}`} data-annotate-remove="" hierarchy="tertiary" onClick={props.remove}>
            {t("remove")}
          </Button>
        ) : null}
        <Button
          className={discarding ? styles.discard : styles.quiet}
          data-annotate-cancel=""
          hierarchy="tertiary"
          // The second press of a double click must not throw the comment away.
          onClick={(event) => event.detail < 2 && cancel()}
        >
          {t(discarding ? "discard" : "cancel")}
        </Button>
        <Button data-annotate-save="" hierarchy="primary" onClick={save}>
          {t(kind === "new" ? "add" : "save")}
        </Button>
      </div>
    </div>
  );
}
