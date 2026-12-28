import { checkValue, type FacetSelf, SessionId, Translations, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionMention, SessionSubject, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { SessionView } from "@earendil-works/pi-roam/v1/transcript";
import {
  ActionRow,
  ChatBubbleIcon,
  ChoiceRow,
  CommandScope,
  command,
  ErrorLine,
  HostedView,
  NotAvailable,
  plugin,
  type RouteShape,
  RowHeading,
  RowList,
  useCommand,
  useErrorText,
  useMessages,
  useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { StartComposer } from "@earendil-works/pi-roam/v1/web/coding";
import { droppedMentions } from "@earendil-works/pi-roam/v1/web/mentions";
import { TimeAgo } from "@earendil-works/pi-roam/v1/web/sessions";
import { SessionParts, SessionSideProvider, type SidePartProps, type SideTabNameProps, sidePart } from "@earendil-works/pi-roam/v1/web/transcript";
import { type ReactNode, useEffect, useRef, useState } from "react";
import styles from "./split.module.css";
import "./zoom.module.css";

// The page's own maker of Loom's names: only this one makes side parts.
const loom = plugin("yassimba.loom");

const labels = loom.messages({
  en: {
    below: "Split chat below",
    right: "Split chat right",
    existing: "Or open a session",
    all: (count: number) => `Show all ${count}`,
    drop: "Open here",
  },
  de: {
    below: "Chat unten teilen",
    right: "Chat rechts teilen",
    existing: "Oder eine Sitzung öffnen",
    all: (count: number) => `Alle ${count} anzeigen`,
    drop: "Hier öffnen",
  },
});

// Keep the new session attached to this pane across navigation and reloads.
type Chat = SessionId | undefined;
const chatRoute: RouteShape<Chat> = {
  parse(segments) {
    const [id] = segments;
    if (segments.length > 1 || (id !== undefined && checkValue(SessionId, id) !== undefined)) return undefined;
    return { value: id as Chat, inner: [] };
  },
  format: (id) => (id === undefined ? [] : [id]),
};

const info = ["info"] as const;
const children = ["children"] as const;
const SHOWN = 8;

/** The project's other named sessions, the newest first. */
function ExistingSessions({ place, own, onPick }: { place: WorkspaceId; own: SessionId; onPick: (id: SessionId) => void }) {
  const { t } = useMessages(labels);
  const errorText = useErrorText();
  const [all, setAll] = useState(false);
  const held = useWorkspace(place, children);
  if (held.kind === "failed") return <ErrorLine text={errorText(held.error)} />;
  if (held.kind !== "ready") return null;
  const sessions = held.held.data.children.rows
    .flatMap((row) =>
      row.kind === SessionWorkspace.name && row.presence.kind === "present" && row.name !== "" && row.workspace !== own
        ? [{ id: row.workspace as SessionId, name: row.name, touchedAt: row.presence.touchedAt }]
        : [],
    )
    .sort((a, b) => b.touchedAt - a.touchedAt);
  if (!sessions.length) return null;
  return (
    <div className={styles.sessions}>
      <RowHeading>{t("existing")}</RowHeading>
      <RowList>
        {(all ? sessions : sessions.slice(0, SHOWN)).map(({ id, name, touchedAt }) => (
          <ChoiceRow key={id} Icon={ChatBubbleIcon} name={name} end={<TimeAgo at={touchedAt} />} onChoose={() => onPick(id)} />
        ))}
        {!all && sessions.length > SHOWN && <ActionRow label={t("all", sessions.length)} onChoose={() => setAll(true)} />}
      </RowList>
    </div>
  );
}

function sessionOn(data: DataTransfer | null): Chat {
  const mentions = data ? droppedMentions(data)?.mentions : undefined;
  const [mention] = mentions ?? [];
  if (mentions?.length !== 1 || mention?.type !== SessionMention.name || checkValue(SessionSubject, mention.subject) !== undefined) return undefined;
  return (mention.subject as SessionSubject).session;
}

/** While a session is dragged on this page, the place in the pane that opens it. */
function SessionDrop({ own, target, onDrop }: { own: SessionId; target: Chat; onDrop: (id: SessionId) => void }) {
  const { t } = useMessages(labels);
  const [dragged, setDragged] = useState<Chat>();
  const [over, setOver] = useState(false);
  useEffect(() => {
    // The browser gives a drag's data only at its start and at the drop.
    const start = (event: DragEvent) => setDragged(sessionOn(event.dataTransfer));
    const end = () => {
      setDragged(undefined);
      setOver(false);
    };
    document.addEventListener("dragstart", start);
    document.addEventListener("dragend", end);
    return () => {
      document.removeEventListener("dragstart", start);
      document.removeEventListener("dragend", end);
    };
  }, []);
  if (dragged === undefined || dragged === own || dragged === target) return null;
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: a drop zone for the pointer; the list of sessions is the keyboard's way.
    <div
      className={styles.drop}
      data-split-drop=""
      data-whole={target === undefined ? "" : undefined}
      data-over={over ? "" : undefined}
      onDragLeave={() => setOver(false)}
      onDragOver={(event) => {
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
        setOver(true);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setDragged(undefined);
        setOver(false);
        onDrop(dragged);
      }}
    >
      <div className={styles.outline}>
        <div className={styles.label}>
          <ChatBubbleIcon />
          <span>{t("drop")}</span>
        </div>
      </div>
    </div>
  );
}

function ChatName({ value, onName }: SideTabNameProps<Chat>) {
  const held = useWorkspace(value, info);
  const name = held.kind === "ready" ? held.held.data.info.name : undefined;
  useEffect(() => onName(name || undefined), [name, onName]);
  return null;
}

function SplitChat({ session, route }: SidePartProps<Chat>) {
  const own = useWorkspace(session, info);
  const place = own.kind === "ready" ? own.held.data.info.parent : undefined;
  const target = route.value;
  const pane = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = pane.current;
    if (!root || !place) return;
    // Wait for the native editor, but never move focus out of another active pane.
    const focus = () => {
      const field = root.querySelector<HTMLElement>("[data-composer-field] [data-message]");
      if (!field?.getClientRects().length) return;
      observer.disconnect();
      if (root.closest("[data-pane-group]")?.hasAttribute("data-focused")) field.focus();
    };
    const observer = new MutationObserver(focus);
    observer.observe(root, { childList: true, subtree: true });
    const frame = requestAnimationFrame(focus);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [place, target]);

  const open = (id: SessionId) => route.replace(id);
  let content: ReactNode;
  if (target !== undefined)
    content = (
      <SessionSideProvider value={undefined}>
        <HostedView key={target} target={{ kind: "workspace", workspace: target }} view={SessionView} piece={[]} onPiece={() => {}} />
      </SessionSideProvider>
    );
  else if (own.kind === "loading") return null;
  else if (own.kind === "failed") return <ErrorLine text={own.error} />;
  else if (!place) return <NotAvailable />;
  else
    content = (
      <CommandScope>
        <div className={styles.start}>
          <StartComposer place={place} onStarted={open} />
          <ExistingSessions place={place} own={session} onPick={open} />
        </div>
      </CommandScope>
    );
  return (
    <div ref={pane} className={styles.pane}>
      <SessionDrop own={session} target={target} onDrop={open} />
      {content}
    </div>
  );
}

/** Adds the two "Split chat" panes and their commands to a session. */
export function splitChat(self: FacetSelf) {
  self.contribute(Translations, labels.translations);
  const parts = [];
  for (const [direction, placement, key] of [
    ["below", "below", "ctrl+space shift+'"],
    ["right", "grouped", "ctrl+space shift+5"],
  ] as const) {
    const title = labels.message(direction);
    const action = { id: loom.id(`split-${direction}`), title, keys: [key] };
    command(self, action);
    parts.push(
      sidePart({
        token: loom.sidePart<Chat>(`split-${direction}`),
        route: chatRoute,
        title,
        placement,
        icon: ChatBubbleIcon,
        tabName: ChatName,
        tabTitle: (id) => (id ? "Chat" : "New chat"),
        component: SplitChat,
        keepMounted: true,
        commands: function SplitCommand({ open }) {
          useCommand(action, () => open());
          return null;
        },
      }),
    );
  }
  self.contribute(SessionParts, parts);
}
