// The sessions that work on the board's items, drawn over it: Excalidraw draws only its own shapes.
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { LockIcon, useLinks, useMessages, usePageSlot, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { type CSSProperties, useEffect, useRef } from "react";
import { useAsking, type Why } from "./asking.ts";
import { BOARDS, Workers } from "./look.ts";
import { messages } from "./messages.ts";
import { colorOf, numberOf, type Owner, type Owners } from "./owners.tsx";
import styles from "./sessions-layer.module.css";
import type { Box, Worked } from "./src/elements.ts";

const INFO = ["info"] as const;
const FACTS = ["info", "activity"] as const;

export function SessionsLayer(props: {
  readonly items: readonly Worked[];
  readonly owners: Owners;
  /** The item a dragged session would go on. */
  readonly target: Box | undefined;
  readonly onDetach: ((item: string, session: string) => void) | undefined;
}) {
  const { items, owners, target, onDetach } = props;
  const layer = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = layer.current;
    // A turn of the wheel on a session moves the board, as beside it. Not React's: that one can't keep the page from zooming.
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      element?.parentElement?.querySelector("canvas.interactive")?.dispatchEvent(new WheelEvent("wheel", event));
    };
    element?.addEventListener("wheel", wheel, { passive: false });
    return () => element?.removeEventListener("wheel", wheel);
  }, []);
  return (
    <div className={styles.layer} data-sessions="" ref={layer}>
      <div className={styles.scene}>
        {target && <div className={styles.target} style={{ left: target.x, top: target.y, width: target.width, height: target.height }} />}
        {items.length > 0 && <Items items={items} owners={owners} onDetach={onDetach} />}
      </div>
    </div>
  );
}

/** Apart, so that a board without sessions follows nobody's. */
function Items({ items, owners, onDetach }: Pick<Parameters<typeof SessionsLayer>[0], "items" | "owners" | "onDetach">) {
  const asking = useAsking();
  const [workers] = usePageSlot(Workers, BOARDS);
  return items.map(({ id, x, y, width, height, sessions, corner, bare, task }) => (
    <div key={id} className={styles.item} style={{ left: x, top: y, width, height }}>
      {bare && (
        <span className={styles.names}>
          {sessions.map((session) => (
            <Name key={session} session={session as SessionId} />
          ))}
        </span>
      )}
      <div
        className={styles.markers}
        data-workers={workers ? (corner === 0 ? "edge" : "top") : undefined}
        style={workers ? undefined : { right: `${corner * 100}%`, top: `${corner * 100}%` }}
      >
        {sessions.map((session) => (
          <Marker
            key={session}
            session={session as SessionId}
            owner={owners.get(session)}
            why={asking.get(session)?.why}
            worker={workers}
            onDetach={onDetach && (() => onDetach(id, session))}
          />
        ))}
        {task && <Ready />}
      </div>
    </div>
  ));
}

/** Where a session would come, once a person starts it. */
function Ready() {
  const { t } = useMessages(messages);
  return (
    <span className={styles.marker} data-status="ready" role="img" aria-label={t("readyToStart")}>
      <span className={styles.ready}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M8 5l11 7-11 7z" fill="currentColor" />
        </svg>
      </span>
      <span className={styles.tip}>
        <span className={styles.about}>
          <span className={styles.name}>{t("readyToStart")}</span>
        </span>
      </span>
    </span>
  );
}

function Name({ session }: { readonly session: SessionId }) {
  const { t } = useMessages(messages);
  const held = useWorkspace(session, INFO);
  if (held.kind === "loading") return null;
  return <span className={styles.name}>{held.kind === "ready" ? held.held.data.info.name || t("kind") : t("privateSession")}</span>;
}

export const WORDS = { "needs-you": "needsYou", failed: "failedRun", working: "working", "new-answer": "newAnswer" } as const;
/** What a little worker says of it. */
const SAYS = { "needs-you": "sayNeedsYou", failed: "sayFailed", "new-answer": "sayNewAnswer" } as const;
/** Closer to the top of the board than this, a marker's words go under it. */
const ROOM_ABOVE = 60;

/** A session as a round marker, with what it is doing on its edge, or as a little worker, who says it. */
function Marker({
  session,
  owner,
  why,
  worker,
  onDetach,
}: {
  readonly session: SessionId;
  readonly owner: Owner | undefined;
  readonly why: Why | undefined;
  readonly worker: boolean;
  readonly onDetach: (() => void) | undefined;
}) {
  const { t } = useMessages(messages);
  const links = useLinks();
  const held = useWorkspace(session, FACTS);
  if (held.kind === "loading") return null;
  // Gone, or not this person's to see: one answer for both.
  const data = held.kind === "ready" ? held.held.data : undefined;
  const name = data ? data.info.name || t("kind") : t("privateSession");
  const attention = data?.activity.attention;
  // What asks most of the person comes first.
  const status = why === "needs-you" ? why : attention === "failed" || attention === "working" ? attention : why === "new-answer" ? why : "quiet";
  const words = data && status !== "quiet" ? t(WORDS[status]) : undefined;
  // The robot is made anew with each `status`: a leap it made for the last one would count as made for this one.
  const says = data && worker && status !== "quiet" && status !== "working" ? t(SAYS[status]) : undefined;
  const place = (marker: HTMLElement) => {
    const above = marker.getBoundingClientRect().top - (marker.closest("[data-whiteboard]")?.getBoundingClientRect().top ?? 0);
    marker.toggleAttribute("data-below", above < ROOM_ABOVE);
  };
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: only says on which side its words fit; the button in it takes the press.
    <span
      className={styles.marker}
      data-board-session={session}
      data-status={data ? status : "private"}
      style={{ ...colorOf(owner), "--beat-offset": numberOf(session) } as CSSProperties}
      onPointerEnter={(event) => place(event.currentTarget)}
      onFocus={(event) => place(event.currentTarget)}
    >
      <button
        type="button"
        className={styles.open}
        aria-label={`${data && owner?.name ? `${name}, ${owner.name}` : name}${words ? `: ${words}` : ""}`}
        disabled={!data}
        onClick={() => links.open({ kind: "workspace", workspace: session })}
      >
        {worker ? <Worker key={status} mood={MOODS[data ? status : "quiet"]} /> : data ? initials(name) : <LockIcon />}
      </button>
      {says && (
        <span className={styles.says} aria-hidden="true">
          {says}
        </span>
      )}
      <span className={styles.tip}>
        <span className={styles.about}>
          <span className={styles.name}>{name}</span>
          {data && owner?.name && <span className={styles.owner}>{owner.name}</span>}
          {words && <span className={styles.words}>{words}</span>}
          {onDetach && (
            <button type="button" className={styles.detach} aria-label={t("detach", name)} title={t("detach", name)} onClick={onDetach}>
              ×
            </button>
          )}
        </span>
      </span>
    </span>
  );
}

const EYES = {
  awake: "M18 22v4M26 22v4",
  asleep: "M15.500 24.500h5M23.500 24.500h5",
  hurt: "M16 22l4 4M20 22l-4 4M24 22l4 4M28 22l-4 4",
  happy: "M15.500 25.500q2.500 -4 5 0M23.500 25.500q2.500 -4 5 0",
} as const;
const MOODS = { "needs-you": "awake", working: "awake", failed: "hurt", "new-answer": "happy", quiet: "asleep" } as const;

/** A little robot: each part apart, so that each can move. Its feet are on the lower edge. */
export function Worker({ mood }: { readonly mood: keyof typeof EYES }) {
  return (
    <svg viewBox="0 0 44 48" className={styles.worker} aria-hidden="true">
      <g className={styles.body}>
        <g className={styles.antenna}>
          <path d="M22 13V6" stroke="currentColor" strokeWidth="2.200" />
          <circle className={styles.light} cx="22" cy="4.500" r="3" />
        </g>
        <path className={styles.leftArm} d="M7.500 26v7" stroke="currentColor" strokeWidth="4.500" strokeLinecap="round" />
        <path className={styles.rightArm} d="M36.500 26v7" stroke="currentColor" strokeWidth="4.500" strokeLinecap="round" />
        <path d="M16.500 37v8.750M27.500 37v8.750" stroke="currentColor" strokeWidth="4.500" strokeLinecap="round" />
        <rect x="8" y="12" width="28" height="28" rx="11" fill="currentColor" />
        <rect x="12" y="17.500" width="20" height="13" rx="6.500" fill="#15181c" />
        <g className={styles.gaze}>
          <path
            className={mood === "awake" ? styles.blink : undefined}
            d={EYES[mood]}
            fill="none"
            stroke="#fff"
            strokeWidth={mood === "awake" ? 3.4 : 1.9}
            strokeLinecap="round"
          />
        </g>
      </g>
    </svg>
  );
}

/** The first letters of its first two words, or the first two of its only one. */
export function initials(name: string): string {
  const words = name.match(/[\p{L}\p{N}]+/gu) ?? [];
  const letters = words.length > 1 ? words.slice(0, 2).map((word) => [...word][0]) : [...(words[0] ?? name)].slice(0, 2);
  return letters.join("").toUpperCase();
}
