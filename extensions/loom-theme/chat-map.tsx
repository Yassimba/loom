// The strip at the right of a chat: a scroll bar that shows where your messages, pull requests, pictures and cards are. It covers
// what Pi has drawn of the chat, as Pi's own scroll bar does. Older messages join it as they load.
//
// A mark is as far down the strip as its message is down the chat. Marks that would overlap move apart, so the strip has a scale
// of its own there: `convert` goes from one to the other.
//
// A long chat has tens of thousands of elements. So a scroll changes one element only, a change in the chat reads only the rows it
// is in, and sizes are read in a ResizeObserver, where the browser has just worked them out.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import { createPortal, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { type PointerEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { CardIcon, PictureIcon, PullIcon } from "./apps-icons.tsx";
import styles from "./chat-map.module.css";
import { SessionPulls } from "./chat-pulls.ts";
import { messages } from "./messages.ts";
import { convert, spread, squeezeOf } from "./spread.ts";

type Kind = "you" | "pull" | "picture" | "card";
/** What a row of the chat has to show. */
type Found = {
  readonly kind: Kind;
  /** How far down its row it is, as a part of it. Its exact place would make the browser lay out rows that are off the screen. */
  readonly down: number;
  readonly size: number;
  /** What you wrote, or the number of the pull request. */
  readonly text: string;
  readonly url?: string;
};
/** `row` is the name that Pi gives the row. */
type Mark = Found & { readonly key: string; readonly row: string };
type Drawn = { readonly scroller: HTMLElement; readonly marks: readonly Mark[] };

const ICONS = { pull: PullIcon, picture: PictureIcon, card: CardIcon };
const PARTS: Readonly<Record<Kind, string>> = {
  you: '[data-transcript-user="own"]',
  pull: "[data-transcript-answer] a[href]",
  picture: "[data-transcript-images], [data-chat-images]",
  card: "[data-genui-card]",
};
const PULLS = ["pulls"] as const;
const PULL_URL = /^https:\/\/[^/]+\/.+\/(?:pull|merge_requests)\/(\d+)/;
/** An agent writes many times a second. */
const READ_MS = 200;
/** The size of an icon, with some room. */
const ICON = 20;
/** The dash of a message is taller for a longer message, between these. */
const [SHORT, TALL] = [6, 24];
/** Room above and below the strip, as in the CSS. */
const MARGIN = 12;

export function ChatMap({ where: { session, conversation } }: ComposerButtonProps) {
  return session && conversation ? <InChat key={`${session} ${conversation}`} session={session} /> : null;
}

function InChat({ session }: { readonly session: SessionId }) {
  const marker = useRef<HTMLSpanElement>(null);
  const [chat, setChat] = useState<Element | null>(null);
  const drawn = useDrawn(chat);
  useLayoutEffect(() => setChat(marker.current?.closest("[data-attach-drop]") ?? null), []);
  // Without the marker, Pi gives this place in the message box no room.
  if (chat === null) return <span hidden ref={marker} />;
  const list = drawn?.scroller.parentElement;
  return drawn && list ? createPortal(<Strip {...drawn} session={session} />, list) : null;
}

function useDrawn(chat: Element | null): Drawn | undefined {
  const [drawn, setDrawn] = useState<Drawn>();
  useEffect(() => {
    if (chat === null) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let scroller: HTMLElement | null = null;
    let last = "";
    const known = new WeakMap<Element, readonly Found[]>();
    const read = () => {
      timer = undefined;
      const now = scroller?.isConnected ? scroller : chat.querySelector<HTMLElement>("[data-transcript-scroller]");
      const marks = now ? readMarks(now, known) : [];
      const text = JSON.stringify(marks);
      if (now === scroller && text === last) return;
      [scroller, last] = [now, text];
      setDrawn(now ? { scroller: now, marks } : undefined);
    };
    const soon = () => {
      timer ??= setTimeout(read, READ_MS);
    };
    soon();
    const changes = new MutationObserver((records) => {
      // The message box is in here too, and so is the strip.
      if (!scroller?.isConnected) return soon();
      for (const target of new Set(records.map((record) => record.target))) {
        if (!scroller.contains(target)) continue;
        const row = target instanceof Element && target.closest("[data-row-key]");
        if (row) known.delete(row);
        soon();
      }
    });
    changes.observe(chat, { childList: true, subtree: true });
    return () => {
      clearTimeout(timer);
      changes.disconnect();
    };
  }, [chat]);
  return drawn;
}

const rowsOf = (scroller: HTMLElement) => [...(scroller.firstElementChild?.children ?? [])] as HTMLElement[];

function readMarks(scroller: HTMLElement, known: WeakMap<Element, readonly Found[]>): readonly Mark[] {
  const seen = new Set<string>();
  return rowsOf(scroller).flatMap((row) => {
    const name = row.dataset.scrollAnchor;
    if (name === undefined) return [];
    const found = known.get(row) ?? readRow(row);
    known.set(row, found);
    return found.flatMap((it): Mark[] => {
      // Only where a pull request first comes up: an agent repeats the link in most of its answers.
      if (it.url !== undefined && seen.has(it.url)) return [];
      if (it.url !== undefined) seen.add(it.url);
      return [{ ...it, key: `${name} ${it.kind} ${it.url ?? ""}`, row: name }];
    });
  });
}

function readRow(row: Element): readonly Found[] {
  const found: Found[] = [];
  const own = row.querySelector(PARTS.you);
  if (own) {
    const text = own.querySelector("p")?.textContent?.trim() ?? "";
    found.push({ kind: "you", down: 0.5, size: Math.min(TALL, SHORT + Math.round(text.length / 50)), text: text.slice(0, 80) });
  }
  for (const kind of ["picture", "card"] as const) if (row.querySelector(PARTS[kind])) found.push({ kind, down: 0.5, size: ICON, text: "" });
  for (const link of row.querySelectorAll<HTMLAnchorElement>(PARTS.pull)) {
    const [url, number = ""] = PULL_URL.exec(link.href) ?? [];
    // At the end of the answer, where agents put it.
    if (url !== undefined) found.push({ kind: "pull", down: 1, size: ICON, text: number, url });
  }
  return found;
}

function Strip({ scroller, marks, session }: Drawn & { readonly session: SessionId }) {
  const { t } = useMessages(messages);
  const strip = useRef<HTMLElement>(null);
  const view = useRef<HTMLSpanElement>(null);
  const scrollTo = useRef<(y: number) => void>(undefined);
  /** Of the strip, in pixels; 0 while all of the chat fits on the screen. */
  const [length, setLength] = useState(0);
  const params = useMemo(() => ({ session }), [session]);
  const hold = useHeld(SessionPulls, params, PULLS);
  const pulls = hold.kind === "ready" ? [...hold.held.data.pulls.rows] : [];
  const sizes = useMemo(() => {
    const all = marks.map(({ size }) => size);
    const squeeze = squeezeOf(all, length);
    return all.map((size) => size * squeeze);
  }, [marks, length]);

  useLayoutEffect(() => {
    let stripScale: readonly number[] = [0, length];
    let chatScale = stripScale;
    let [height, seen, start] = [1, 0, 0];
    const show = () => {
      if (view.current === null) return;
      const top = scroller.scrollTop - start;
      const from = convert(top, chatScale, stripScale);
      view.current.style.transform = `translateY(${from}px)`;
      view.current.style.height = `${convert(top + seen, chatScale, stripScale) - from}px`;
    };
    const measure = () => {
      [height, seen] = [scroller.scrollHeight, scroller.clientHeight];
      // In Safari before 27, Pi counts from the end of the chat, so this and the places of the rows are below 0.
      start = scroller.dataset.reversed === undefined ? 0 : seen - height;
      const rows = new Map(rowsOf(scroller).map((row) => [row.dataset.scrollAnchor, row]));
      let last = 0;
      const places = marks.map(({ row, down }) => {
        const at = rows.get(row);
        // A row that just went keeps the place of the one before, until the marks are read again.
        if (at) last = at.offsetTop - start + down * at.offsetHeight;
        return last;
      });
      const middles = spread(
        places.map((place) => (place / height) * length),
        sizes,
        length,
      );
      stripScale = [0, ...middles, length];
      chatScale = [0, ...places, height];
      // Not through React: an answer changes these with every line.
      const buttons = strip.current?.querySelectorAll("button") ?? [];
      for (const [at, button] of buttons.entries()) button.style.top = `${Math.round(middles[at] ?? 0)}px`;
      setLength(height > seen + 1 ? seen - 2 * MARGIN : 0);
      show();
    };
    scrollTo.current = (y) => {
      scroller.scrollTop = start + convert(y, stripScale, chatScale) - seen / 2;
    };
    // It also calls this once at the start.
    const resizes = new ResizeObserver(measure);
    resizes.observe(scroller);
    if (scroller.firstElementChild) resizes.observe(scroller.firstElementChild);
    scroller.addEventListener("scroll", show, { passive: true });
    return () => {
      resizes.disconnect();
      scroller.removeEventListener("scroll", show);
    };
  }, [scroller, marks, sizes, length]);

  // Hides the browser's own scroll bar.
  useLayoutEffect(() => {
    if (length === 0) return;
    scroller.dataset.loomMapped = "";
    return () => {
      delete scroller.dataset.loomMapped;
    };
  }, [scroller, length]);

  const top = useRef(0);
  const pressedAt = useRef<number>(undefined);
  const dragTo = (event: PointerEvent<HTMLElement>) => scrollTo.current?.(event.clientY - top.current);
  const goTo = ({ row, kind, url }: Mark) => {
    const at = scroller.querySelector(`[data-scroll-anchor="${CSS.escape(row)}"]`);
    const part = at?.querySelector(url ? `a[href^="${CSS.escape(url)}"]` : PARTS[kind]) ?? at;
    if (part) scroller.scrollTop += part.getBoundingClientRect().top - scroller.getBoundingClientRect().top - scroller.clientHeight / 4;
  };
  const words = ({ kind, text, url }: Mark) => {
    if (kind !== "pull") return kind === "you" ? text || t("yourMessage") : t(kind);
    const title = pulls.find((pull) => pull.url === url)?.title;
    return title ? `#${text} ${title}` : `#${text}`;
  };
  if (length === 0) return null;

  return (
    <nav
      aria-label={t("chatMap")}
      className={styles.strip}
      data-chat-map=""
      // The press keeps the focus where it was. Without a tabIndex, Pi moves it to the whole pane, which takes 0.2 s in a long chat.
      onMouseDown={(event) => event.preventDefault()}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        top.current = event.currentTarget.getBoundingClientRect().top;
        pressedAt.current = event.clientY;
        // On a mark, wait: it can be a click.
        if ((event.target as Element).closest("button")) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        dragTo(event);
      }}
      onPointerLeave={() => {
        pressedAt.current = undefined;
      }}
      onPointerMove={(event) => {
        if (pressedAt.current === undefined) return;
        const nav = event.currentTarget;
        if (!nav.hasPointerCapture(event.pointerId)) {
          if (Math.abs(event.clientY - pressedAt.current) < 4) return;
          nav.setPointerCapture(event.pointerId);
        }
        dragTo(event);
      }}
      onPointerUp={() => {
        pressedAt.current = undefined;
      }}
      onWheel={(event) => {
        scroller.scrollTop += event.deltaY;
      }}
      ref={strip}
      tabIndex={-1}
    >
      <span className={styles.view} ref={view} />
      {marks.map((mark, at) => {
        const Icon = mark.kind === "you" ? undefined : ICONS[mark.kind];
        return (
          <button
            aria-label={words(mark)}
            className={styles.mark}
            data-kind={mark.kind}
            data-state={pulls.find((pull) => pull.url === mark.url)?.state}
            key={mark.key}
            onClick={() => goTo(mark)}
            // An icon keeps its size. `measure` gives each its place.
            style={{ height: Icon ? mark.size : Math.max(2, sizes[at] ?? 0) }}
            // The keyboard scrolls the chat itself, and these would be many stops.
            tabIndex={-1}
            type="button"
          >
            {Icon && <Icon />}
          </button>
        );
      })}
    </nav>
  );
}
