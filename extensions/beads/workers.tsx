import { checkValue, type EpochMs, type SessionId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionMention, SessionSubject } from "@earendil-works/pi-roam/v1/sessions";
import { CloseIcon, useLinks, useMessages, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { carriesMentions, droppedMentions } from "@earendil-works/pi-roam/v1/web/mentions";
import { TimeAgo } from "@earendil-works/pi-roam/v1/web/sessions";
import { type DragEvent, useContext, useRef } from "react";
import { doing, useAgents, workWords } from "../whiteboard/agents.ts";
import { type Status, statusOf, WORDS } from "../whiteboard/asking.ts";
import { messages as statusMessages } from "../whiteboard/messages.ts";
import styles from "./beads.module.css";
import type { Bead } from "./contract.ts";
import { Live } from "./live.ts";
import { messages } from "./messages.ts";
import { nameOf, sessionIn } from "./src/actor.ts";
import { mostUrgent, type Section } from "./src/place.ts";

const FACTS = ["info", "activity"] as const;

type Props = {
  readonly bead: Bead & { readonly section?: Section };
  /** "one" names the chat that needs the person most, and counts the others. */
  readonly names: "all" | "one" | "none";
  /** Set on an open bead, which also shows the names and subagents of its chats. */
  readonly onRemove?: ((session: string) => void) | undefined;
};

export function Workers({ bead, names, onRemove }: Props) {
  const { t } = useMessages(messages);
  const live = useContext(Live);
  const isStalled = bead.section === "stalled";
  const other = bead.group === "working" && sessionIn(bead.assignee) === "" ? nameOf(bead.assignee) : "";
  const count = bead.sessions.length + (other === "" ? 0 : 1);
  if (bead.group === "done") return null;
  const isAsking = bead.group === "you" && names !== "none" && !onRemove;
  if (count === 0 && !isStalled && !isAsking) return null;
  const named = names !== "none";
  const isShort = names === "one";
  const urgent = mostUrgent(bead.sessions.flatMap((session) => live.get(session) ?? []))?.session ?? bead.sessions[0];
  const sessions = isShort && urgent ? [urgent] : bead.sessions;
  const showsOther = other !== "" && !(isShort && urgent);
  if (isAsking)
    return (
      <span className={styles.workers} data-named="">
        <span className={styles.status} data-status="needs-you">
          {t("asks")}
        </span>
      </span>
    );
  return (
    <span className={styles.workers} data-named={named ? "" : undefined}>
      {sessions.map((session) => (
        <Chat key={session} named={named} onRemove={onRemove && (() => onRemove(session))} session={session} />
      ))}
      {showsOther ? (
        <span className={styles.worker} title={other}>
          <Marker name={other} />
          <span className={named ? styles.workerName : styles.hidden}>{other}</span>
        </span>
      ) : null}
      {isShort && count > 1 ? <More count={count - 1} /> : null}
      {isStalled ? <TimeAgo at={Date.parse(bead.updatedAt) as EpochMs} className={styles.since} /> : null}
    </span>
  );
}

type ChatProps = { readonly session: string; readonly named: boolean; readonly onRemove: (() => void) | undefined };

function Chat({ session, named, onRemove }: ChatProps) {
  const { t } = useMessages(messages);
  const { t: words } = useMessages(statusMessages);
  const live = useContext(Live).get(session);
  const links = useLinks();
  const held = useWorkspace(session as WorkspaceId, FACTS);
  if (held.kind === "loading") return null;
  const data = held.kind === "ready" ? held.held.data : undefined;
  // A bead that is open says so, to take the chat off it.
  if (!data && !onRemove) return null;
  const name = data ? data.info.name || t("chat") : t("chatGone");
  const attention = data?.activity.attention;
  // A card in a chat has no `Live`, so it falls back to what the chat itself says.
  const status = live?.status ?? statusOf(attention, undefined);
  const about = data ? `${name} (${status === "quiet" ? t("chatStopped") : words(WORDS[status])})` : name;
  const isOpened = onRemove !== undefined;
  const showsStatus = named && status !== "quiet";
  const inside = (
    <>
      {showsStatus && !isOpened ? null : <Marker name={data ? name : "?"} state={status} />}
      <span className={styles.workerWords}>
        {showsStatus && !isOpened ? null : <span className={named ? styles.workerName : styles.hidden}>{name}</span>}
        {showsStatus ? <ChatStatus session={session as SessionId} status={status} /> : null}
      </span>
    </>
  );
  return (
    <span className={styles.worker} data-session={session} data-state={status}>
      {data ? (
        <a aria-label={about} className="nopan" draggable={false} href={links.href({ kind: "workspace", workspace: session as WorkspaceId })} title={about}>
          {inside}
        </a>
      ) : (
        <span title={about}>{inside}</span>
      )}
      {onRemove ? (
        <button aria-label={t("takeOff", name)} onClick={onRemove} title={t("takeOff", name)} type="button">
          <CloseIcon />
        </button>
      ) : null}
      {isOpened && data ? <Subagents session={session as SessionId} /> : null}
    </span>
  );
}

function More({ count }: { readonly count: number }) {
  const { t } = useMessages(messages);
  return (
    <span className={styles.since} title={t("andMore", count)}>
      <span aria-hidden="true">+{count}</span>
      <span className={styles.hidden}>{t("andMore", count)}</span>
    </span>
  );
}

type ChatStatusProps = { readonly session: SessionId; readonly status: Status };

export function ChatStatus({ session, status }: ChatStatusProps) {
  const { t } = useMessages(statusMessages);
  if (status === "quiet") return null;
  return (
    <span className={styles.status} data-status={status}>
      {status === "working" ? <Work session={session} /> : t(WORDS[status])}
    </span>
  );
}

function Work({ session }: { readonly session: SessionId }) {
  const { t } = useMessages(statusMessages);
  return workWords(useAgents(session), t);
}

function Subagents({ session }: { readonly session: SessionId }) {
  const { t } = useMessages(statusMessages);
  const active = useAgents(session)?.subagents.filter(({ run }) => run.kind === "busy" || run.kind === "failed") ?? [];
  if (active.length === 0) return null;
  return (
    <span className={styles.subagents}>
      {active.map(({ conversation, name, run }) => (
        <span key={conversation}>
          {name}
          <span className={styles.status} data-status={run.kind === "busy" ? "working" : "failed"}>
            {doing(run, t) ?? t("failedRun")}
          </span>
        </span>
      ))}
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

function initials(name: string): string {
  const words = name.match(/[\p{L}\p{N}]+/gu) ?? [];
  const letters = words.length > 1 ? words.slice(0, 2).map((word) => [...word][0]) : [...(words[0] ?? name)].slice(0, 2);
  return letters.join("").toUpperCase();
}

export const takesChats = ({ project, id, group }: Bead) => (group === "done" ? {} : { "data-takes": JSON.stringify([project, id]) });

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
