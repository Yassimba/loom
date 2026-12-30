// Who works on a bead: the chats of Pi on it, with what each does now, and whoever has it outside Pi.
import type { SessionId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { checkValue } from "@earendil-works/pi-roam/v1";
import { SessionMention, SessionSubject } from "@earendil-works/pi-roam/v1/sessions";
import { CloseIcon, useLinks, useMessages, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { carriesMentions, droppedMentions } from "@earendil-works/pi-roam/v1/web/mentions";
import { type DragEvent, useRef } from "react";
import styles from "./beads.module.css";
import type { Bead } from "./contract.ts";
import { messages } from "./messages.ts";
import { nameOf, sessionIn } from "./src/actor.ts";

const FACTS = ["info", "activity"] as const;
const STATES = { working: "chatWorking", failed: "chatFailed" } as const;

type Props = {
  readonly bead: Bead;
  /** `one`: a name only when nobody else is on it. */
  readonly names: "all" | "one" | "none";
  readonly onRemove?: ((session: string) => void) | undefined;
};

export function Workers({ bead, names, onRemove }: Props) {
  // Somebody or something that Pi has no chat of.
  const other = bead.group === "working" && sessionIn(bead.assignee) === "" ? nameOf(bead.assignee) : "";
  const count = bead.sessions.length + (other === "" ? 0 : 1);
  if (count === 0 || bead.group === "done") return null;
  const named = names === "all" || (names === "one" && count === 1);
  return (
    <span className={styles.workers} data-named={named ? "" : undefined}>
      {bead.sessions.map((session) => (
        <Chat key={session} named={named} onRemove={onRemove && (() => onRemove(session))} session={session} />
      ))}
      {other === "" ? null : (
        <span className={styles.worker} title={other}>
          <Marker name={other} />
          <span className={named ? styles.workerName : styles.hidden}>{other}</span>
        </span>
      )}
    </span>
  );
}

type ChatProps = { readonly session: string; readonly named: boolean; readonly onRemove: (() => void) | undefined };

function Chat({ session, named, onRemove }: ChatProps) {
  const { t } = useMessages(messages);
  const links = useLinks();
  const held = useWorkspace(session as WorkspaceId, FACTS);
  if (held.kind === "loading") return null;
  const data = held.kind === "ready" ? held.held.data : undefined;
  const name = data ? data.info.name || t("chat") : t("chatGone");
  const state = STATES[data?.activity.attention as keyof typeof STATES] ?? "chatStopped";
  const words = data ? `${name} (${t(state)})` : name;
  const inside = (
    <>
      <Marker name={data ? name : "?"} state={state} />
      <span className={named ? styles.workerName : styles.hidden}>{name}</span>
    </>
  );
  return (
    <span className={styles.worker} data-session={session} data-state={state}>
      {data ? (
        <a aria-label={words} className="nopan" draggable={false} href={links.href({ kind: "workspace", workspace: session as WorkspaceId })} title={words}>
          {inside}
        </a>
      ) : (
        <span title={words}>{inside}</span>
      )}
      {onRemove ? (
        <button aria-label={t("takeOff", name)} onClick={onRemove} title={t("takeOff", name)} type="button">
          <CloseIcon />
        </button>
      ) : null}
    </span>
  );
}

function Marker({ name, state }: { readonly name: string; readonly state?: string }) {
  return (
    <span aria-hidden="true" className={styles.marker} data-state={state}>
      {initials(name)}
    </span>
  );
}

/** The first letters of its first two words, or the first two of its only one. */
function initials(name: string): string {
  const words = name.match(/[\p{L}\p{N}]+/gu) ?? [];
  const letters = words.length > 1 ? words.slice(0, 2).map((word) => [...word][0]) : [...(words[0] ?? name)].slice(0, 2);
  return letters.join("").toUpperCase();
}

/** What a chat can be dropped on. One that is closed takes none. */
export const takesChats = ({ project, id, group }: Bead) => (group === "done" ? {} : { "data-takes": JSON.stringify([project, id]) });

/** Puts a chat that is dragged from the sidebar on the bead it is dropped on. For the element around all beads. */
export function useChatDrop(onDrop: (bead: Pick<Bead, "project" | "id">, session: SessionId) => void) {
  const over = useRef<Element>(undefined);
  const mark = (element: Element | undefined) => {
    if (over.current === element) return;
    over.current?.removeAttribute("data-taking");
    element?.setAttribute("data-taking", "");
    over.current = element;
  };
  const under = (event: DragEvent) => {
    if (!carriesMentions(event.dataTransfer, [SessionMention.name])) return undefined;
    return (event.target instanceof Element && event.target.closest("[data-takes]")) || undefined;
  };
  return {
    onDragOverCapture: (event: DragEvent) => {
      const bead = under(event);
      mark(bead);
      if (!bead) return;
      event.preventDefault();
      event.stopPropagation();
      event.dataTransfer.dropEffect = "copy";
    },
    onDragLeave: (event: DragEvent) => {
      if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) mark(undefined);
    },
    onDropCapture: (event: DragEvent) => {
      const bead = under(event);
      mark(undefined);
      if (!bead) return;
      event.preventDefault();
      event.stopPropagation();
      const [project, id] = JSON.parse(bead.getAttribute("data-takes") ?? "[]") as [string, string];
      for (const { type, subject } of droppedMentions(event.dataTransfer)?.mentions ?? [])
        if (type === SessionMention.name && checkValue(SessionSubject, subject) === undefined)
          onDrop({ project, id }, (subject as { session: SessionId }).session);
    },
  };
}
