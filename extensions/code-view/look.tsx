// Point at a word of the code, or tap it, to see its type and to go to its definition or references.

import { Markdown } from "@earendil-works/elanor-markdown/react";
import { Button, Popover } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useFileLink } from "@earendil-works/pi-roam/v1/web/files";
import { type MouseEvent, type PointerEvent, type ReactNode, useEffect, useRef, useState } from "react";
import styles from "./code-view.module.css";
import { messages } from "./messages.ts";
import type { Looked, Place, Want } from "./own.ts";
import { Note } from "./parts.tsx";
import { languageOf } from "./src/language-servers.ts";
import { useHelper } from "./use-helper.ts";

/** Long enough that moving over code opens nothing. */
const HOVER_MS = 450;
const WORD = /[\p{L}\p{N}_$]+/gu;

type Word = { readonly line: number; readonly column: number; readonly box: DOMRect };
type Answer = { readonly text?: string; readonly places?: readonly Place[]; readonly install?: string };
type Shown = Word & { readonly want: Want; readonly byHover: boolean; readonly answer?: Answer; readonly error?: string };

type LookProps = {
  readonly session: SessionId;
  readonly conversation: ConversationKey;
  readonly root: string;
  readonly path: string;
  readonly children: ReactNode;
};

export const Look = (props: LookProps) => (languageOf(props.path) ? <LookAtWords {...props} /> : props.children);

function LookAtWords({ session, conversation, root, path, children }: LookProps) {
  const { t } = useMessages(messages);
  const helper = useHelper(session);
  const action = useAction();
  const [shown, setShown] = useState<Shown>();
  const waiting = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** The word the mouse is on: a late answer about another one opens nothing. */
  const hovered = useRef<Word>(undefined);
  /** Set once the project turns out to have no server: pointing at a word then stays silent. */
  const isMissing = useRef(false);
  useEffect(() => () => clearTimeout(waiting.current), []);

  const ask = async (word: Word, want: Want, byHover: boolean) => {
    if (!helper) return;
    if (!byHover) setShown({ ...word, want, byHover });
    const result = await action.overlap((ctx) => helper.look({ conversation, path, line: word.line - 1, column: word.column, want }, ctx));
    const answer = result.kind === "done" ? answerOf(result.value) : undefined;
    isMissing.current = answer?.install !== undefined;
    // Pointing is no question: without something to say it says nothing.
    if (byHover && (!answer?.text || hovered.current !== word)) return;
    setShown((now) => {
      const isStill = now?.line === word.line && now.column === word.column && now.want === want;
      if (byHover ? now !== undefined : !isStill) return now;
      return { ...word, want, byHover, ...(answer ? { answer } : { error: result.kind === "done" ? "" : result.error }) };
    });
  };
  const onClick = (event: MouseEvent) => {
    if (!event.currentTarget.contains(event.target as Node)) return;
    clearTimeout(waiting.current);
    // Selecting text is no click on a word.
    const word = getSelection()?.isCollapsed === false ? undefined : wordAt(event.clientX, event.clientY);
    if (word) void ask(word, "type", false);
  };
  const onPointerMove = (event: PointerEvent) => {
    if (event.pointerType !== "mouse" || event.buttons > 0) return;
    clearTimeout(waiting.current);
    // React sends what happens in the popup here too.
    if (!event.currentTarget.contains(event.target as Node)) return;
    const { clientX, clientY } = event;
    waiting.current = setTimeout(() => {
      const word = wordAt(clientX, clientY);
      setShown((now) => (now?.byHover && (now.line !== word?.line || now.column !== word.column) ? undefined : now));
      if (word?.line === hovered.current?.line && word?.column === hovered.current?.column) return;
      hovered.current = word;
      if (word && !isMissing.current) void ask(word, "type", true);
    }, HOVER_MS);
  };
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: the words of a diff take no focus, and the editor and the file pane read the code too.
    // biome-ignore lint/a11y/noStaticElementInteractions: see above.
    <div
      className={styles.look}
      data-has-types={helper !== undefined || undefined}
      onClick={onClick}
      onPointerLeave={() => {
        clearTimeout(waiting.current);
        hovered.current = undefined;
      }}
      onPointerMove={onPointerMove}
    >
      {children}
      <Popover.Root onOpenChange={(isOpen) => !isOpen && setShown(undefined)} open={shown !== undefined}>
        <Popover.Portal>
          <Popover.Positioner align="start" anchor={shown && { getBoundingClientRect: () => shown.box }} side="bottom" sideOffset={4}>
            <Popover.Popup aria-label={path} className={styles.popup} data-code-view-look="" finalFocus={false} initialFocus={!shown?.byHover}>
              {shown ? (
                <>
                  <Said shown={shown} />
                  {shown.answer?.places ? <Places close={() => setShown(undefined)} places={shown.answer.places} root={root} /> : null}
                  {shown.want === "type" && shown.answer && !shown.answer.install ? (
                    <div className={styles.lookActions}>
                      <Button hierarchy="secondary" onClick={() => void ask(shown, "definition", false)}>
                        {t("definition")}
                      </Button>
                      <Button hierarchy="secondary" onClick={() => void ask(shown, "references", false)}>
                        {t("references")}
                      </Button>
                    </div>
                  ) : null}
                </>
              ) : null}
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    </div>
  );
}

function Said({ shown: { answer, error } }: { readonly shown: Shown }) {
  const { t } = useMessages(messages);
  if (error !== undefined) return <Note>{error}</Note>;
  if (!answer) return <Note>{t("startingServer")}</Note>;
  if (answer.install !== undefined)
    return (
      <>
        <Note>{t("noServer")}</Note>
        <pre className={styles.command}>{answer.install}</pre>
      </>
    );
  if (answer.places) return answer.places.length === 0 ? <Note>{t("noPlaces")}</Note> : null;
  return answer.text ? <Markdown text={answer.text} /> : <Note>{t("noType")}</Note>;
}

function Places({ places, root, close }: { readonly places: readonly Place[]; readonly root: string; readonly close: () => void }) {
  return (
    <ul className={styles.places}>
      {places.map((place) => (
        <li key={`${place.path}:${place.line}`}>
          <PlaceLink close={close} place={place} root={root} />
        </li>
      ))}
    </ul>
  );
}

function PlaceLink({ place: { path, line, text }, root, close }: { readonly place: Place; readonly root: string; readonly close: () => void }) {
  const open = useFileLink(path);
  const short = path.startsWith(`${root}/`) ? path.slice(root.length + 1) : path;
  return (
    <button
      disabled={!open}
      onClick={(event) => {
        open?.(line, event.currentTarget);
        close();
      }}
      title={`${path}:${line}`}
      type="button"
    >
      <span>
        {short}:{line}
      </span>
      <code>{text}</code>
    </button>
  );
}

function answerOf(looked: Looked): Answer {
  if (looked.kind === "type") return { text: looked.text };
  if (looked.kind === "places") return { places: looked.places };
  return looked.kind === "noServer" ? { install: looked.install } : {};
}

/** The word of the file as it is now at a point of the screen. */
function wordAt(x: number, y: number): Word | undefined {
  const caret = document.caretPositionFromPoint?.(x, y) ?? rangeAt(x, y);
  const code = caret && (caret.offsetNode instanceof Element ? caret.offsetNode : caret.offsetNode.parentElement)?.closest("code[data-line]");
  if (!caret || !code) return undefined;
  const before = document.createRange();
  before.setStart(code, 0);
  before.setEnd(caret.offsetNode, caret.offset);
  const at = before.toString().length;
  const found = [...(code.textContent ?? "").matchAll(WORD)].find(({ index, 0: word }) => at >= index && at <= index + word.length);
  if (!found) return undefined;
  const box = boxOf(code, found.index, found.index + found[0].length);
  // A caret is also found beside the text, at the end of the line.
  return box && x >= box.left - 2 && x <= box.right + 2 ? { line: Number(code.getAttribute("data-line")), column: found.index, box } : undefined;
}

/** Safari before 26 has only this. */
function rangeAt(x: number, y: number) {
  const range = document.caretRangeFromPoint?.(x, y);
  return range && { offsetNode: range.startContainer, offset: range.startOffset };
}

function boxOf(code: Element, from: number, to: number): DOMRect | undefined {
  const texts = document.createTreeWalker(code, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  let at = 0;
  for (let text = texts.nextNode(); text; text = texts.nextNode()) {
    const length = text.textContent?.length ?? 0;
    if (from >= at && from < at + length) range.setStart(text, from - at);
    if (to > at && to <= at + length) {
      range.setEnd(text, to - at);
      return range.getBoundingClientRect();
    }
    at += length;
  }
  return undefined;
}
