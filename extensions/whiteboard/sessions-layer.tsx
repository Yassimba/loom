// The sessions that work on the board's items, drawn over it: Excalidraw draws only its own shapes.
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { LockIcon, useLinks, useMessages, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useRef } from "react";
import { useAgents, workWords } from "./agents.ts";
import { statusOf, useAsking, type Why, WORDS } from "./asking.ts";
import { messages } from "./messages.ts";
import { colorOf, type Owner, type Owners } from "./owners.tsx";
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
  return items.map(({ id, x, y, width, height, sessions, corner, bare, task }) => (
    <div key={id} className={styles.item} style={{ left: x, top: y, width, height }}>
      {bare && (
        <span className={styles.names}>
          {sessions.map((session) => (
            <Name key={session} session={session as SessionId} />
          ))}
        </span>
      )}
      <div className={styles.markers} style={{ right: `${corner * 100}%`, top: `${corner * 100}%` }}>
        {sessions.map((session) => (
          <Marker
            key={session}
            session={session as SessionId}
            owner={owners.get(session)}
            why={asking.get(session)?.why}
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

/** Closer to the top of the board than this, a marker's words go under it. */
const ROOM_ABOVE = 60;

/** A session as a round marker, with what it is doing on its edge. */
function Marker({
  session,
  owner,
  why,
  onDetach,
}: {
  readonly session: SessionId;
  readonly owner: Owner | undefined;
  readonly why: Why | undefined;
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
  const status = statusOf(attention, why);
  const words = data && status !== "quiet" ? t(WORDS[status]) : undefined;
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
      style={colorOf(owner)}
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
        {data ? initials(name) : <LockIcon />}
      </button>
      <span className={styles.tip}>
        <span className={styles.about}>
          <span className={styles.name}>{name}</span>
          {data && owner?.name && <span className={styles.owner}>{owner.name}</span>}
          {words && <span className={styles.words}>{status === "working" ? <Work session={session} /> : words}</span>}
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

function Work({ session }: { readonly session: SessionId }) {
  const { t } = useMessages(messages);
  return workWords(useAgents(session), t);
}

/** The first letters of its first two words, or the first two of its only one. */
export function initials(name: string): string {
  const words = name.match(/[\p{L}\p{N}]+/gu) ?? [];
  const letters = words.length > 1 ? words.slice(0, 2).map((word) => [...word][0]) : [...(words[0] ?? name)].slice(0, 2);
  return letters.join("").toUpperCase();
}
