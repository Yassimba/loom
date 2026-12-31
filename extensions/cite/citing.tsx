import { Button, Composer } from "@earendil-works/elanor-react";
import { checkValue, type SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { createPortal, useMessages, usePopup } from "@earendil-works/pi-roam/v1/web";
import type { MentionChip } from "@earendil-works/pi-roam/v1/web/mentions";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import styles from "./cite.module.css";
import { CommentPanel } from "./comment-panel.tsx";
import { CitationMention, CitationSubject, citationLabel, MENTIONS_READ, TEXT_MAX } from "./contract.ts";
import { messages } from "./messages.ts";
import { type Passage, passageIn, rangeOf, transcriptOf } from "./passage.ts";
import { type Box, placeButton, visibleView } from "./place.ts";
import { QuoteIcon } from "./quote-icon.tsx";

const SETTLED_MS = 150;

type Selected = { readonly passage: Passage; readonly range: Range; readonly refused?: "tooLong" | "tooMany" };
type Editing =
  | { readonly kind: "new"; readonly passage: Passage; readonly range: Range }
  | {
      readonly kind: "edit";
      readonly id: string;
      readonly subject: CitationSubject;
      readonly range?: Range | undefined;
    };

export function Citing({ where, insert, focus }: ComposerButtonProps) {
  const { session, conversation } = where;
  if (session === undefined || conversation === undefined) return null;
  return <CitingIn conversation={conversation} focus={focus} insert={insert} key={conversation} session={session} />;
}

function CitingIn(
  props: Pick<ComposerButtonProps, "insert" | "focus"> & {
    readonly session: SessionId;
    readonly conversation: ConversationKey;
  },
) {
  const { session, conversation, insert, focus } = props;
  const actions = Composer.useActions<MentionChip>();
  const [composer, setComposer] = useState<HTMLElement>();
  const [selected, setSelected] = useState<Selected>();
  const [editing, setEditing] = useState<Editing>();
  const popup = usePopup();
  const { onOpenChange } = popup;
  const shown = popup.open ? editing : undefined;

  const open = useCallback(
    (next: Editing) =>
      // iOS opens the keyboard only if the field gets focus during the press.
      flushSync(() => {
        setSelected(undefined);
        setEditing(next);
        onOpenChange(true);
      }),
    [onOpenChange],
  );
  const close = () => {
    onOpenChange(false);
    // On a phone, focus would open the keyboard over the text to cite next.
    if (!matchMedia("(pointer: coarse)").matches) focus();
  };

  const transcript = useCallback(
    (range?: Range): HTMLElement | undefined => {
      const own = `[data-transcript="${conversation}"]`;
      let around = composer?.parentElement;
      while (around && around.querySelector(own) === null) around = around.parentElement;
      if (!around) return undefined;
      if (range === undefined) return around.querySelector<HTMLElement>(own) ?? undefined;
      const found = transcriptOf(range);
      return found?.matches(own) && around.contains(found) ? found : undefined;
    },
    [composer, conversation],
  );

  useEffect(() => {
    if (composer === undefined) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let pressing = false;
    const read = () => {
      const selection = getSelection();
      if (selection === null || selection.isCollapsed || selection.rangeCount === 0) return setSelected(undefined);
      const range = selection.getRangeAt(0).cloneRange();
      const from = transcript(range);
      const passage = from === undefined ? undefined : passageIn(from, range);
      if (passage === undefined) return setSelected(undefined);
      const mentions = actions.getValue().filter((part) => typeof part !== "string" && part.kind === "mention");
      const refused = passage.text.length > TEXT_MAX ? "tooLong" : mentions.length >= MENTIONS_READ ? "tooMany" : undefined;
      setSelected({ passage, range, ...(refused === undefined ? {} : { refused }) });
    };
    const later = () => {
      clearTimeout(timer);
      if (!pressing) timer = setTimeout(read, SETTLED_MS);
    };
    const onButton = (event: Event) => event.target instanceof Element && event.target.closest("[data-cite]") !== null;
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
  }, [composer, transcript, actions]);

  useEffect(() => {
    if (composer === undefined) return;
    const click = (event: MouseEvent) => {
      const chip = event.target instanceof Element ? event.target.closest("[data-cite-chip]") : null;
      const id = chip?.closest("[data-chip-id]")?.getAttribute("data-chip-id");
      const found = actions.getValue().find((part) => typeof part !== "string" && part.id === id);
      if (found === undefined || typeof found === "string" || !isCitation(found)) return;
      const drawn = transcript();
      const { subject } = found;
      const range = drawn === undefined || subject.session !== session ? undefined : rangeOf(drawn, subject);
      open({ kind: "edit", id: found.id, subject, range });
    };
    composer.addEventListener("click", click);
    return () => composer.removeEventListener("click", click);
  }, [composer, transcript, actions, open, session]);

  useHighlight(shown?.range);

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
  const save = (comment: string) => {
    if (shown === undefined) return;
    if (shown.kind === "new") insert([chipOf({ session, conversation, ...shown.passage, comment })]);
    else if (comment !== shown.subject.comment) replace(shown.id, chipOf({ ...shown.subject, comment }));
    close();
  };
  const near = (): Box => {
    if (shown?.kind === "new") return boxOf(shown.range);
    const chip = shown && composer?.querySelector(`[data-chip-id="${CSS.escape(shown.id)}"]`);
    return (chip ?? composer ?? document.body).getBoundingClientRect();
  };
  return (
    <>
      {composer === undefined ? <Found found={setComposer} /> : null}
      {selected === undefined || shown !== undefined
        ? null
        : createPortal(
            <CiteButton
              cite={() => {
                getSelection()?.removeAllRanges();
                open({ kind: "new", passage: selected.passage, range: selected.range });
              }}
              gone={() => setSelected(undefined)}
              selected={selected}
            />,
            document.body,
          )}
      {shown === undefined
        ? null
        : createPortal(
            <CommentPanel
              close={close}
              comment={shown.kind === "new" ? "" : shown.subject.comment}
              key={shown.kind === "new" ? "new" : shown.id}
              kind={shown.kind}
              near={near}
              remove={() => {
                if (shown.kind === "edit") replace(shown.id, "");
                close();
              }}
              save={save}
              text={shown.kind === "new" ? shown.passage.text : shown.subject.text}
            />,
            document.body,
          )}
    </>
  );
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

function CiteButton(props: { readonly selected: Selected; readonly cite: () => void; readonly gone: () => void }) {
  const { selected, cite, gone } = props;
  const { range, refused } = selected;
  const { t } = useMessages(messages);
  const float = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const touch = matchMedia("(pointer: coarse)").matches;
    let frame = 0;
    const place = () => {
      const element = float.current;
      const scroller = transcriptOf(range)?.getBoundingClientRect();
      if (element === null) return;
      const near = boxOf(range);
      if (scroller === undefined || near.top > scroller.bottom || near.top + near.height < scroller.top) return gone();
      const size = { width: element.offsetWidth, height: element.offsetHeight };
      const { left, top } = placeButton(near, size, visibleView(), touch);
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
  }, [range, gone]);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: no control of its own; it keeps a press on its button from dropping the selection.
    <div
      className={`${styles.card} ${styles.float} ${styles.button}`}
      data-cite=""
      onMouseDown={(event) => event.preventDefault()}
      onPointerDown={(event) => event.preventDefault()}
      ref={float}
    >
      <Button disabled={refused !== undefined} hierarchy="tertiary" iconStart={<QuoteIcon />} onClick={cite}>
        {refused === "tooLong" ? t("tooLong") : refused === "tooMany" ? t("tooMany", MENTIONS_READ) : t("cite")}
      </Button>
    </div>
  );
}

function useHighlight(range: Range | undefined): void {
  useEffect(() => {
    if (range === undefined || typeof Highlight === "undefined" || !CSS.highlights) return;
    CSS.highlights.set("yassimba-cite", new Highlight(range));
    return () => {
      CSS.highlights.delete("yassimba-cite");
    };
  }, [range]);
}

const boxOf = (range: Range): Box => range.getBoundingClientRect();

/** Always uses a new id, because the composer treats a known id as the chip it already has. */
function chipOf(subject: CitationSubject): MentionChip {
  const id = `cite-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return { kind: "mention", id, label: citationLabel(subject), type: CitationMention.name, subject };
}

function isCitation(chip: MentionChip): chip is MentionChip & { readonly subject: CitationSubject } {
  return chip.type === CitationMention.name && checkValue(CitationSubject, chip.subject) === undefined;
}
