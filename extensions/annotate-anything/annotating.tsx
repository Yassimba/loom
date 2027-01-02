import { Button, Composer } from "@earendil-works/elanor-react";
import { checkValue, type SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { createPortal, EditIcon, useCommand, useCommandKeys, useMe, useMessages, usePopup } from "@earendil-works/pi-roam/v1/web";
import type { MentionChip } from "@earendil-works/pi-roam/v1/web/mentions";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import styles from "./annotate.module.css";
import { AnnotateCommand } from "./command.ts";
import { CommentPanel } from "./comment-panel.tsx";
import { AnnotationMention, AnnotationSubject, annotationInFull, annotationLabel, annotationSteps, MENTIONS_READ, TEXT_MAX } from "./contract.ts";
import { MessageButtons, senderOf, wordsOf } from "./message-buttons.tsx";
import { messages, namesIn } from "./messages.ts";
import { ownsSteps, type Passage, passageIn, rangeOf, transcriptOf } from "./passage.ts";
import { type Box, placeButton, placeInCorner, visibleView } from "./place.ts";
import type { Mention } from "./receivers.ts";
import { quoteOf } from "./reply-quote.ts";
import { drawnPart, elementOf, isPart, lastAnswer, levelsOf, passageOf, STEPS, thingAround } from "./things.ts";

const SETTLED_MS = 150;

/** Long enough to reach the button, which sticks out of a small picture. */
const LEAVE_MS = 300;

/** Longer, so that the button does not follow every move over a card, and stays while the pointer goes to it. */
const PART_MS = 350;

/** Not one that only selects itself, such as a note on a screenshot. */
const CONTROLS = "button:not([aria-pressed]), a, input, label, select, textarea, [role=button]";

/** What a comment is about, on the page. */
type Mark = Range | Element;
/** `levels`: the whole thing and the parts that lead to `mark`. Kept, because a chart names a part only under the pointer. */
type Target = { readonly passage: Passage; readonly mark: Mark; readonly box: Box; readonly levels: readonly Mark[]; readonly refused?: "tooLong" | "tooMany" };
type Editing = {
  readonly kind: "new" | "edit";
  readonly id: string;
  readonly passage: Passage;
  readonly comment: string;
  /** A pasted annotation can be about another chat. */
  readonly from: Pick<AnnotationSubject, "session" | "conversation">;
  /** As in `Target`. When editing, the thing can be gone from the page. */
  readonly levels: readonly (Mark | undefined)[];
  /** Which of `levels` the comment is about. */
  readonly level: number;
  /** Who wrote it, for a comment that goes to people. */
  readonly author: string;
  /** Where a new comment goes. A long line chart removes a point once the pointer leaves it. */
  readonly box?: Box;
};

export function Annotating({ where, insert, focus }: ComposerButtonProps) {
  const { session, conversation } = where;
  if (session === undefined || conversation === undefined) return null;
  return <AnnotatingIn conversation={conversation} focus={focus} insert={insert} key={conversation} session={session} />;
}

function AnnotatingIn(
  props: Pick<ComposerButtonProps, "insert" | "focus"> & {
    readonly session: SessionId;
    readonly conversation: ConversationKey;
  },
) {
  const { session, conversation, insert, focus } = props;
  const actions = Composer.useActions<MentionChip>();
  const [composer, setComposer] = useState<HTMLElement>();
  const { t } = useMessages(messages);
  const me = useMe();
  const myName = me?.kind === "person" ? me.name : undefined;
  const authorOf = useCallback(
    (mark: Mark | undefined, { from, thing }: Passage) => {
      const node = mark instanceof Element ? mark : mark?.startContainer;
      const element = node instanceof Element ? node : node?.parentElement;
      const sender = element ? senderOf(element, myName) : "";
      return sender || (from === "answer" || thing !== undefined ? "Pi" : t("someone"));
    },
    [myName, t],
  );
  const [selected, setSelected] = useState<Target>();
  const [pointed, setPointed] = useState<Target>();
  const [editing, setEditing] = useState<Editing>();
  const isOnPart = useRef(false);
  isOnPart.current = pointed?.passage.path !== undefined;
  const popup = usePopup();
  const { onOpenChange } = popup;
  const shown = popup.open ? editing : undefined;

  const open = useCallback(
    (next: Editing) =>
      // iOS opens the keyboard only if the field gets focus during the press.
      flushSync(() => {
        setSelected(undefined);
        setPointed(undefined);
        setEditing(next);
        onOpenChange(true);
      }),
    [onOpenChange],
  );
  const close = () => {
    onOpenChange(false);
    // On a phone, focus would open the keyboard over the text to annotate next.
    if (!matchMedia("(pointer: coarse)").matches) focus();
  };

  const transcript = useCallback(
    (mark?: Mark): HTMLElement | undefined => {
      const own = `[data-transcript="${conversation}"]`;
      let around = composer?.parentElement;
      while (around && around.querySelector(own) === null) around = around.parentElement;
      if (!around) return undefined;
      if (mark === undefined) return around.querySelector<HTMLElement>(own) ?? undefined;
      const steps = mark instanceof Element ? mark.closest(STEPS) : null;
      if (steps !== null) {
        const drawn = around.querySelector<HTMLElement>(own);
        return drawn !== null && ownsSteps(drawn, steps) ? drawn : undefined;
      }
      const found = transcriptOf(mark);
      return found?.matches(own) && around.contains(found) ? found : undefined;
    },
    [composer, conversation],
  );

  const targetOf = useCallback(
    (mark: Mark): Target | undefined => {
      const from = transcript(mark);
      if (from === undefined) return undefined;
      const passage = mark instanceof Element ? passageOf(mark) : passageIn(from, mark);
      if (passage === undefined) return undefined;
      const mentions = actions.getValue().filter((part) => typeof part !== "string" && part.kind === "mention");
      const refused = passage.text.length > TEXT_MAX ? "tooLong" : mentions.length >= MENTIONS_READ ? "tooMany" : undefined;
      const levels = mark instanceof Element && passage.path !== undefined ? levelsOf(mark).slice(-passage.path.length - 1) : [mark];
      return { passage, mark, box: nearOf(mark), levels, ...(refused === undefined ? {} : { refused }) };
    },
    [transcript, actions],
  );
  const annotate = useCallback(
    (target: Target | undefined) => {
      // The button then says why it can't be annotated.
      if (target?.refused !== undefined) return setPointed(target);
      if (target === undefined) return;
      getSelection()?.removeAllRanges();
      const { passage, mark, levels } = target;
      const author = authorOf(mark, passage);
      open({ kind: "new", author, id: chipId(), passage, comment: "", from: { session, conversation }, levels, level: levels.length - 1, box: target.box });
    },
    [open, authorOf, session, conversation],
  );
  useCommand(AnnotateCommand, () => {
    if (shown !== undefined) return;
    const range = selectedRange();
    if (range !== undefined) return annotate(targetOf(range));
    const drawn = transcript();
    const answer = drawn && lastAnswer(drawn);
    annotate(pointed ?? (answer && targetOf(answer)));
  });

  useEffect(() => {
    if (composer === undefined) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let pressing = false;
    const read = () => {
      const range = selectedRange();
      setSelected(range && targetOf(range));
    };
    const later = () => {
      clearTimeout(timer);
      if (!pressing) timer = setTimeout(read, SETTLED_MS);
    };
    const onButton = (event: Event) => event.target instanceof Element && event.target.closest("[data-annotate]") !== null;
    const down = (event: PointerEvent) => {
      if (event.pointerType === "touch" || onButton(event)) return;
      pressing = true;
      clearTimeout(timer);
    };
    const up = () => {
      if (!pressing) return;
      pressing = false;
      later();
    };
    document.addEventListener("selectionchange", later);
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("pointerup", up, true);
    document.addEventListener("pointercancel", up, true);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("selectionchange", later);
      document.removeEventListener("pointerdown", down, true);
      document.removeEventListener("pointerup", up, true);
      document.removeEventListener("pointercancel", up, true);
    };
  }, [composer, targetOf]);

  useEffect(() => {
    if (composer === undefined) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const point = (node: Element | undefined, after: number) => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        // Only now: a chart names what is under the pointer after this event.
        const thing = node && thingAround(node);
        setPointed(thing && targetOf(thing));
      }, after);
    };
    const over = ({ target, pointerType, buttons }: PointerEvent) => {
      if (pointerType === "touch" || buttons !== 0 || !(target instanceof Element)) return;
      if (target.closest("[data-annotate]") !== null) return clearTimeout(timer);
      const thing = thingAround(target);
      point(target, thing === undefined ? LEAVE_MS : isPart(thing) || isOnPart.current ? PART_MS : SETTLED_MS);
    };
    let isTouch = false;
    const down = (event: PointerEvent) => {
      isTouch = event.pointerType === "touch";
    };
    const click = ({ target }: MouseEvent) => {
      if (!(target instanceof Element)) return;
      const whole = target.closest("[data-annotate-whole]")?.closest("[data-transcript-answer], [data-transcript-user]");
      if (whole) return annotate(targetOf(whole.matches("[data-transcript-user]") ? wordsOf(whole) : whole));
      // A tap on a control does what the control is for: a picture opens, a card's button is pressed.
      if (isTouch && target.closest("[data-annotate]") === null) point(target.closest(CONTROLS) === null ? target : undefined, 0);
    };
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("pointerover", over);
    document.addEventListener("click", click);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("pointerdown", down, true);
      document.removeEventListener("pointerover", over);
      document.removeEventListener("click", click);
    };
  }, [composer, targetOf, annotate]);

  useEffect(() => {
    if (composer === undefined) return;
    const click = (event: MouseEvent) => {
      const chip = event.target instanceof Element ? event.target.closest("[data-annotate-chip]") : null;
      const id = chip?.closest("[data-chip-id]")?.getAttribute("data-chip-id");
      const found = actions.getValue().find((part) => typeof part !== "string" && part.id === id);
      if (found === undefined || typeof found === "string" || !isAnnotation(found)) return;
      const drawn = transcript();
      const subject: AnnotationSubject = found.subject;
      const { session: ofSession, conversation: ofConversation, comment, ...passage } = subject;
      const markOf = (annotated: Passage) =>
        drawn === undefined || ofSession !== session ? undefined : (rangeOf(drawn, annotated) ?? elementOf(drawn, annotated));
      const level = passage.path?.length ?? 0;
      const levels = Array.from({ length: level + 1 }, (_, at) => markOf(atLevel(passage, at)));
      open({
        kind: "edit",
        id: found.id,
        author: authorOf(levels.findLast(isThere), passage),
        passage,
        comment,
        from: { session: ofSession, conversation: ofConversation },
        levels,
        level,
      });
    };
    composer.addEventListener("click", click);
    return () => composer.removeEventListener("click", click);
  }, [composer, transcript, actions, open, authorOf, session]);

  // A part is small, so show which one the button is about.
  useMarked(
    shown === undefined && selected === undefined && pointed?.passage.path !== undefined
      ? pointed.mark
      : shown?.levels.slice(0, shown.level + 1).findLast(isThere),
  );

  const replace = (id: string, part: MentionChip | "") => {
    let start = 0;
    for (const each of actions.getValue()) {
      if (typeof each !== "string" && each.id === id) {
        actions.insert(part, { at: { start, end: start + 1 } });
        return;
      }
      start += typeof each === "string" ? each.length : 1;
    }
  };
  const save = (comment: string, mentions: readonly Mention[]) => {
    if (shown === undefined) return;
    const chip = chipOf({ ...shown.from, ...atLevel(shown.passage, shown.level), comment });
    if (shown.kind === "new") insert([chip]);
    else if (comment !== shown.comment || shown.level < shown.levels.length - 1) replace(shown.id, chip);
    // So that Pi can read what the comment tags, such as a file.
    if (mentions.length > 0) insert(mentions.flatMap((mention) => [{ ...mention, id: chipId() } as MentionChip, " "]));
    close();
  };
  const near = (): Box => {
    // Stays where it opened when someone picks a bigger part, or its buttons move from under the pointer.
    if (shown?.box !== undefined) return nearOf(shown.levels.at(-1), shown.box);
    const chip = shown && composer?.querySelector(`[data-chip-id="${CSS.escape(shown.id)}"]`);
    return (chip ?? composer ?? document.body).getBoundingClientRect();
  };
  const button = selected ?? pointed;
  return (
    <>
      {composer === undefined ? <Found found={setComposer} /> : null}
      {composer === undefined ? null : <MessageButtons transcript={transcript} />}
      {button === undefined || shown !== undefined
        ? null
        : createPortal(
            <AnnotateButton
              annotate={() => annotate(button)}
              gone={() => (button === selected ? setSelected(undefined) : setPointed(undefined))}
              target={button}
            />,
            document.body,
          )}
      {shown === undefined
        ? null
        : createPortal(
            <CommentPanel
              chat={() => transcript()?.getBoundingClientRect()}
              annotated={annotationInFull(shown.passage, namesIn(t))}
              conversation={conversation}
              id={shown.id}
              quote={quoteOf(shown.author, quotedText(atLevel(shown.passage, shown.level), namesIn(t)) || t("noText"))}
              sent={() => {
                if (shown.kind === "edit") replace(shown.id, "");
                close();
              }}
              session={session}
              path={annotationSteps(shown.passage, namesIn(t))}
              level={shown.level}
              setLevel={(level) => setEditing({ ...shown, level })}
              close={close}
              comment={shown.comment}
              key={shown.id}
              kind={shown.kind}
              near={near}
              remove={() => {
                if (shown.kind === "edit") replace(shown.id, "");
                close();
              }}
              save={save}
            />,
            document.body,
          )}
    </>
  );
}

/** The words themselves, or else what the thing is called. */
const quotedText = (passage: Passage, names: ReturnType<typeof namesIn>): string =>
  passage.path === undefined && (passage.thing === undefined || passage.thing === "answer") ? passage.text : annotationInFull(passage, names);

function atLevel(passage: Passage, level: number): Passage {
  const { path, ...whole } = passage;
  return path === undefined || level === 0 ? whole : { ...whole, path: path.slice(0, level) };
}

/** Removed afterwards, because any element here gives the row a height. */
function Found({ found }: { readonly found: (composer: HTMLElement) => void }) {
  const mark = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    let around = mark.current?.parentElement;
    while (around && around.querySelector("[data-composer-field]") === null) around = around.parentElement;
    if (around) found(around);
  }, [found]);
  return <span hidden ref={mark} />;
}

function AnnotateButton(props: { readonly target: Target; readonly annotate: () => void; readonly gone: () => void }) {
  const { target, annotate, gone } = props;
  const { mark, box, passage, refused } = target;
  const isThing = mark instanceof Element;
  // On the corner of a small part, the button would cover it.
  const inCorner = isThing && refused === undefined && passage.path === undefined;
  const { t } = useMessages(messages);
  const keys = useCommandKeys(AnnotateCommand);
  const float = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const touch = matchMedia("(pointer: coarse)").matches;
    let frame = 0;
    const place = () => {
      const element = float.current;
      const scroller = ((isThing ? mark.closest(STEPS) : null) ?? transcriptOf(mark))?.getBoundingClientRect();
      if (element === null) return;
      const near = nearOf(mark, box);
      if (scroller === undefined || near.top > scroller.bottom || near.top + near.height < scroller.top) return gone();
      const size = { width: element.offsetWidth, height: element.offsetHeight };
      const { left, top } = inCorner ? placeInCorner(near, size, scroller) : placeButton(near, size, visibleView(), touch);
      element.style.left = `${left}px`;
      element.style.top = `${top}px`;
    };
    const later = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(place);
    };
    place();
    document.addEventListener("scroll", later, { capture: true, passive: true });
    window.addEventListener("resize", later);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("scroll", later, { capture: true });
      window.removeEventListener("resize", later);
    };
  }, [mark, box, isThing, inCorner, gone]);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: no control of its own; it keeps a press on its button from dropping the selection.
    <div
      className={`${styles.card} ${styles.float} ${styles.button}`}
      data-annotate=""
      onMouseDown={(event) => event.preventDefault()}
      onPointerDown={(event) => event.preventDefault()}
      ref={float}
    >
      <Button disabled={refused !== undefined} hierarchy="tertiary" iconStart={<EditIcon />} onClick={annotate}>
        {refused === "tooLong" ? t("tooLong") : refused === "tooMany" ? t("tooMany", MENTIONS_READ) : t("annotate")}
        {isThing || refused !== undefined || keys === null || matchMedia("(pointer: coarse)").matches ? null : <kbd className={styles.keys}>{keys}</kbd>}
      </Button>
    </div>
  );
}

function useMarked(mark: Mark | undefined): void {
  useEffect(() => {
    if (mark instanceof Element) {
      const drawn = drawnPart(mark);
      drawn.setAttribute("data-annotate-marked", "");
      return () => drawn.removeAttribute("data-annotate-marked");
    }
    if (mark === undefined || typeof Highlight === "undefined" || !CSS.highlights) return;
    CSS.highlights.set("yassimba-annotate", new Highlight(mark));
    return () => {
      CSS.highlights.delete("yassimba-annotate");
    };
  }, [mark]);
}

function selectedRange(): Range | undefined {
  const selection = getSelection();
  return selection === null || selection.isCollapsed || selection.rangeCount === 0 ? undefined : selection.getRangeAt(0).cloneRange();
}

const isThere = (mark: Mark | undefined): mark is Mark => mark !== undefined && (!(mark instanceof Element) || mark.isConnected);

/** Beside its buttons for an answer, which can be taller than the screen. */
const nearOf = (mark: Mark | undefined, before?: Box): Box => {
  if (before !== undefined && !isThere(mark)) return before;
  if (mark === undefined) return document.body.getBoundingClientRect();
  if (!(mark instanceof Element)) return mark.getBoundingClientRect();
  return (mark.querySelector("[data-annotate-whole]") ?? drawnPart(mark)).getBoundingClientRect();
};

/** Always a new one, because the composer treats a known id as the chip it already has. */
const chipId = () => `annotate-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

const chipOf = (subject: AnnotationSubject): MentionChip => ({
  kind: "mention",
  id: chipId(),
  label: annotationLabel(subject),
  type: AnnotationMention.name,
  subject,
});

function isAnnotation(chip: MentionChip): chip is MentionChip & { readonly subject: AnnotationSubject } {
  return chip.type === AnnotationMention.name && checkValue(AnnotationSubject, chip.subject) === undefined;
}
