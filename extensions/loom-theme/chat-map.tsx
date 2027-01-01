// The strip at the right of a chat: a scroll bar that shows where your messages, tags, commits, pictures and so on are, in all of the
// chat. Pi draws only a part of it, so the server reads the marks from what is stored (`marks.ts`).
//
// There are three scales, and `convert` goes from one to the next: the pixels that Pi has drawn, places in the whole chat (`marks.ts`
// estimates these), and the strip. On the strip, marks that would overlap move apart.
//
// A long chat has tens of thousands of elements. So a scroll changes one element only, and sizes are read in a ResizeObserver, where
// the browser has just worked them out.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { createPortal, useHeld, useMe, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type ComposerButtonProps, TranscriptEntryLink } from "@earendil-works/pi-roam/v1/web/transcript";
import type { EntryId } from "@earendil-works/pi-roam/v1/worker";
import { type ComponentType, type PointerEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { CardIcon, CommitIcon, FailedIcon, PullIcon, PushIcon, StoppedIcon, SummaryIcon, TagIcon } from "./apps-icons.tsx";
import styles from "./chat-map.module.css";
import { SessionPulls } from "./chat-pulls.ts";
import type { MarksOfChat } from "./marks.ts";
import { messages } from "./messages.ts";
import { convert, spread, squeezeOf } from "./spread.ts";
import { type Kind, type Shown, shownTo, useMarks } from "./use-marks.ts";

/** The other kinds are only a shape. */
const ICONS: Partial<Record<Kind, ComponentType>> = {
  tag: TagIcon,
  tagged: TagIcon,
  pull: PullIcon,
  card: CardIcon,
  commit: CommitIcon,
  push: PushIcon,
  failed: FailedIcon,
  stopped: StoppedIcon,
  summary: SummaryIcon,
};
/** The size of an icon, with some room. */
const ICON = 20;
const SMALL = 8;
/** The dash of a message is taller for a longer message, between these. */
const [SHORT, TALL] = [6, 24];
/** How near a finger has to be to a mark, in pixels. */
const NEAR = 14;
/** How long a phone still shows the strip after a scroll. */
const SHOWN_MS = 1500;
/** Room above and below the strip, as in the CSS. */
const MARGIN = 12;
const PULLS = ["pulls"] as const;
/** The rows below a message or an answer that can hold what is marked, by the names that Pi gives them. */
const WORK = /^(?:run|s|c|r|rn):/;
const SUMMARY = /^(?:cmp|m):/;

const sizeOf = ({ kind, said }: Shown) => (kind === "you" ? Math.min(TALL, SHORT + Math.round((said?.length ?? 0) / 50)) : ICONS[kind] ? ICON : SMALL);
const rowsOf = (scroller: HTMLElement) => [...(scroller.firstElementChild?.children ?? [])] as HTMLElement[];

export function ChatMap({ where: { session, conversation } }: ComposerButtonProps) {
  return session && conversation ? <InChat conversation={conversation} key={`${session} ${conversation}`} session={session} /> : null;
}

type Where = { readonly session: SessionId; readonly conversation: ConversationKey };

function InChat({ session, conversation }: Where) {
  const marker = useRef<HTMLSpanElement>(null);
  const [chat, setChat] = useState<Element | null>(null);
  const scroller = useScroller(chat);
  const [newest, setNewest] = useState("");
  const all = useMarks(session, conversation, newest);
  const me = useMe();
  const person = me?.kind === "person" ? me.person : undefined;
  const marks = useMemo(() => shownTo(all?.marks ?? [], person), [all, person]);
  useLayoutEffect(() => setChat(marker.current?.closest("[data-attach-drop]") ?? null), []);
  // Without the marker, Pi gives this place in the message box no room.
  if (chat === null) return <span hidden ref={marker} />;
  const list = scroller?.parentElement;
  // Not without its marks: a bar that fills up later looks slow.
  return all && list
    ? createPortal(<Strip all={all} conversation={conversation} marks={marks} onNewest={setNewest} scroller={scroller} session={session} />, list)
    : null;
}

/** Pi makes a new one when it loads the chat again. */
function useScroller(chat: Element | null): HTMLElement | null {
  const [scroller, setScroller] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (chat === null) return;
    let now: HTMLElement | null = null;
    const find = () => {
      // An agent writes many times a second.
      if (now?.isConnected) return;
      now = chat.querySelector<HTMLElement>("[data-transcript-scroller]");
      setScroller(now);
    };
    find();
    const changes = new MutationObserver(find);
    changes.observe(chat, { childList: true, subtree: true });
    return () => changes.disconnect();
  }, [chat]);
  return scroller;
}

/** Lets Pi load the part of the chat around an entry and go there. Without the coding app, there is no such link. */
function Jump({ session, conversation, to }: Where & { readonly to: { readonly entry: EntryId } }) {
  const link = useRef<HTMLAnchorElement>(null);
  // Each `to` is a new wish to go somewhere, also to the same entry.
  useEffect(() => link.current?.click(), [to]);
  return (
    <TranscriptEntryLink conversation={conversation} entry={to.entry} session={session}>
      {(href) => (
        // biome-ignore lint/a11y/useAnchorContent: nobody sees this link.
        <a data-pi-roam-reactivate="" hidden href={href} ref={link} />
      )}
    </TranscriptEntryLink>
  );
}

/** Safari ignores a new scroll position while the chat still glides from a flick. */
function stopGlide(scroller: HTMLElement) {
  const before = scroller.style.overflowY;
  scroller.style.overflowY = "hidden";
  requestAnimationFrame(() => {
    scroller.style.overflowY = before;
  });
}

type StripProps = Where & {
  readonly scroller: HTMLElement;
  readonly marks: readonly Shown[];
  readonly all: MarksOfChat;
  readonly onNewest: (row: string) => void;
};

function Strip({ scroller, marks, all, onNewest, session, conversation }: StripProps) {
  const { t } = useMessages(messages);
  const strip = useRef<HTMLElement>(null);
  const view = useRef<HTMLSpanElement>(null);
  /** What the last measure knows: scrolls to a place on the strip, or gives the entry to load for it. */
  const scrollTo = useRef<(y: number) => EntryId | undefined>(undefined);
  /** Gives the row of a mark, or the entry to load for it. */
  const find = useRef<(mark: Shown) => HTMLElement | EntryId | undefined>(undefined);
  const [jump, setJump] = useState<{ readonly entry: EntryId }>();
  /** Of the strip, in pixels; 0 while all of the chat fits on the screen. */
  const [length, setLength] = useState(0);
  const params = useMemo(() => ({ session }), [session]);
  const hold = useHeld(SessionPulls, params, PULLS);
  const pulls = hold.kind === "ready" ? [...hold.held.data.pulls.rows] : [];
  const { sizes, stripScale, placeScale } = useMemo(() => {
    const wanted = marks.map(sizeOf);
    const squeeze = squeezeOf(wanted, length);
    const sizes = wanted.map((size) => size * squeeze);
    const middles = spread(
      marks.map(({ place }) => (place / (all.length || 1)) * length),
      sizes,
      length,
    );
    return { sizes, stripScale: [0, ...middles, length], placeScale: [0, ...marks.map(({ place }) => place), all.length] };
  }, [marks, all, length]);

  useLayoutEffect(() => {
    const starts = new Map(all.starts.map(({ entry, place }) => [`entry:${entry}`, place]));
    /** Of what Pi has drawn: where each message and answer is on the screen, and its place in the whole chat. */
    let drawn: { row: HTMLElement; y: number; place: number }[] = [];
    let chatScale: readonly number[] = [];
    let drawnScale = chatScale;
    /** The parts between what is drawn that Pi has not loaded. */
    let gaps: [number, number][] = [];
    let [height, seen, start] = [1, 0, 0];
    const toStrip = (y: number) => convert(convert(y, chatScale, drawnScale), placeScale, stripScale);
    const show = () => {
      if (view.current === null) return;
      const top = scroller.scrollTop - start;
      const from = toStrip(top);
      view.current.style.transform = `translateY(${from}px)`;
      view.current.style.height = `${toStrip(top + seen) - from}px`;
    };
    const measure = () => {
      [height, seen] = [scroller.scrollHeight, scroller.clientHeight];
      // In Safari before 27, Pi counts from the end of the chat, so this and the places of the rows are below 0.
      start = scroller.dataset.reversed === undefined ? 0 : seen - height;
      [drawn, gaps] = [[], []];
      let gap = false;
      for (const row of rowsOf(scroller)) {
        gap ||= row.dataset.rowKey?.startsWith("gap:") === true;
        const place = starts.get(row.dataset.scrollAnchor ?? "");
        if (place === undefined) continue;
        if (gap) gaps.push([drawn.at(-1)?.place ?? 0, place]);
        gap = false;
        drawn.push({ row, y: row.offsetTop - start, place });
      }
      chatScale = [0, ...drawn.map(({ y }) => y), height];
      drawnScale = [drawn[0]?.place ?? 0, ...drawn.map(({ place }) => place), all.length];
      setLength(height > seen + 1 ? seen - 2 * MARGIN : 0);
      onNewest(scroller.firstElementChild?.lastElementChild?.getAttribute("data-scroll-anchor") ?? "");
      show();
      // Until now, a drag uses the last measure. Without one, it would go to the newest message.
      scrollTo.current = scrollToPlace;
      find.current = findRow;
    };
    /** The entry to load for a place that Pi has not drawn. */
    const missing = (place: number) => {
      const from = all.starts.findLast((it) => it.place <= place) ?? all.starts[0];
      const known = from && from.place >= (drawn[0]?.place ?? 0) && !gaps.some(([a, b]) => from.place > a && from.place < b);
      return known ? undefined : from?.entry;
    };
    const scrollToPlace = (y: number) => {
      const place = convert(y, stripScale, placeScale);
      const entry = missing(place);
      if (entry === undefined) scroller.scrollTop = start + convert(place, drawnScale, chatScale) - seen / 2;
      // Pi loads this once you let go. Until then, only the box follows.
      else if (view.current) view.current.style.transform = `translateY(${y}px)`;
      return entry;
    };
    const findRow = ({ kind, entry, place }: Shown) => {
      const own = scroller.querySelector<HTMLElement>(`[data-scroll-anchor="${kind === "failed" ? "fail" : kind === "stopped" ? "stop" : "entry"}:${entry}"]`);
      if (own) return own;
      const load = missing(place);
      if (load !== undefined) return load;
      const at = drawn.findLastIndex((it) => it.place <= place);
      const wanted = kind === "summary" ? SUMMARY : WORK;
      const above = drawn[at]?.row;
      for (let row = above?.nextElementSibling; row && row !== drawn[at + 1]?.row; row = row.nextElementSibling) {
        if (row instanceof HTMLElement && wanted.test(row.dataset.scrollAnchor ?? "")) return row;
      }
      return above;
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
  }, [scroller, all, placeScale, stripScale, onNewest]);

  // Hides the browser's own scroll bar.
  useLayoutEffect(() => {
    if (length === 0) return;
    scroller.dataset.loomMapped = "";
    return () => {
      delete scroller.dataset.loomMapped;
    };
  }, [scroller, length]);

  /** Shows the strip on a phone, for a while. */
  const keep = useRef<() => void>(undefined);
  useEffect(() => {
    let touched = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const hideLater = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (pressedAt.current !== undefined) return hideLater();
        touched = false;
        delete strip.current?.dataset.shown;
      }, SHOWN_MS);
    };
    keep.current = () => {
      if (strip.current) strip.current.dataset.shown = "";
      hideLater();
    };
    const touch = () => {
      touched = true;
      hideLater();
    };
    // Pi also scrolls by itself, to follow an answer.
    const scrolled = () => {
      if (touched) keep.current?.();
    };
    scroller.addEventListener("touchmove", touch, { passive: true });
    scroller.addEventListener("scroll", scrolled, { passive: true });
    return () => {
      clearTimeout(timer);
      scroller.removeEventListener("touchmove", touch);
      scroller.removeEventListener("scroll", scrolled);
    };
  }, [scroller]);

  const label = useRef<HTMLSpanElement>(null);
  const top = useRef(0);
  const pressedAt = useRef<number>(undefined);
  const moved = useRef(false);
  /** What to load once you let go. */
  const wanted = useRef<EntryId>(undefined);
  const dragTo = (event: PointerEvent<HTMLElement>) => {
    wanted.current = scrollTo.current?.(event.clientY - top.current);
  };
  const goTo = (mark: Shown) => {
    const row = find.current?.(mark);
    if (typeof row === "number") return setJump({ entry: row });
    const part = (mark.url && row?.querySelector(`a[href^="${CSS.escape(mark.url)}"]`)) || row;
    if (part) scroller.scrollTop += part.getBoundingClientRect().top - scroller.getBoundingClientRect().top - scroller.clientHeight / 4;
  };
  const words = ({ kind, text, url, count, said }: Shown) => {
    if (kind === "you") return text || t("yourMessage");
    if (kind === "day") return said ? t("later", said.at, said.since ?? said.at) : "";
    if (kind === "pull") return [`#${text}`, pulls.find((pull) => pull.url === url)?.title].filter(Boolean).join(" ");
    return t(kind, text, count ?? 1);
  };
  const markAt = (y: number) => {
    const far = (at: number) => Math.abs((stripScale[at + 1] ?? 0) - y);
    const [nearest] = marks.map((_, at) => at).sort((a, b) => far(a) - far(b));
    return nearest !== undefined && far(nearest) <= NEAR ? marks[nearest] : undefined;
  };
  /** A finger can't point at a mark, and it covers what is under it. */
  const showLabel = (y: number) => {
    const mark = markAt(y);
    if (!label.current) return;
    label.current.textContent = mark ? words(mark) : "";
    label.current.style.top = `${Math.max(0, Math.min(length, y))}px`;
  };
  const letGo = () => {
    pressedAt.current = undefined;
    wanted.current = undefined;
    if (label.current) label.current.textContent = "";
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
        moved.current = false;
        if (event.pointerType === "touch") {
          event.currentTarget.setPointerCapture(event.pointerId);
          stopGlide(scroller);
          keep.current?.();
          return showLabel(event.clientY - top.current);
        }
        // On a mark, wait: it can be a click.
        if ((event.target as Element).closest("button")) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        dragTo(event);
      }}
      onPointerCancel={letGo}
      onPointerLeave={() => {
        pressedAt.current = undefined;
      }}
      onPointerMove={(event) => {
        if (pressedAt.current === undefined) return;
        const nav = event.currentTarget;
        const isTouch = event.pointerType === "touch";
        if (isTouch ? !moved.current : !nav.hasPointerCapture(event.pointerId)) {
          if (Math.abs(event.clientY - pressedAt.current) < (isTouch ? 8 : 4)) return;
          moved.current = true;
          nav.setPointerCapture(event.pointerId);
        }
        dragTo(event);
        if (isTouch) showLabel(event.clientY - top.current);
      }}
      onPointerUp={(event) => {
        if (event.pointerType === "touch" && pressedAt.current !== undefined && !moved.current) {
          // Most marks are too small for a finger, so the nearest one counts.
          const mark = markAt(event.clientY - top.current);
          if (mark) goTo(mark);
          else dragTo(event);
        }
        if (wanted.current !== undefined) setJump({ entry: wanted.current });
        letGo();
      }}
      onWheel={(event) => {
        scroller.scrollTop += event.deltaY;
      }}
      ref={strip}
      tabIndex={-1}
    >
      <span className={styles.view} ref={view} />
      {marks.map((mark, at) => {
        const Icon = ICONS[mark.kind];
        return (
          <button
            aria-label={words(mark)}
            className={styles.mark}
            data-icon={Icon && ""}
            data-kind={mark.kind}
            data-state={pulls.find((pull) => pull.url === mark.url)?.state}
            key={mark.key}
            onClick={() => goTo(mark)}
            // An icon keeps its size.
            style={{ height: Icon ? ICON : Math.max(2, sizes[at] ?? 0), top: Math.round(stripScale[at + 1] ?? 0) }}
            // The keyboard scrolls the chat itself, and these would be many stops.
            tabIndex={-1}
            type="button"
          >
            {Icon && <Icon />}
          </button>
        );
      })}
      <span aria-hidden="true" className={styles.label} ref={label} />
      {jump && <Jump conversation={conversation} session={session} to={jump} />}
    </nav>
  );
}
