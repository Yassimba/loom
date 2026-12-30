import { checkValue, defineFacet, SessionId, Translations, type WorkspaceId } from "@earendil-works/pi-roam/v1";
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
  pageHold,
  plugin,
  type RouteShape,
  RowHeading,
  RowList,
  useCommand,
  useErrorText,
  useMessages,
  usePageSlot,
  useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { StartComposer } from "@earendil-works/pi-roam/v1/web/coding";
import { droppedMentions } from "@earendil-works/pi-roam/v1/web/mentions";
import { TimeAgo } from "@earendil-works/pi-roam/v1/web/sessions";
import { SessionParts, SessionSideProvider, type SidePartProps, type SideTabNameProps, sidePart } from "@earendil-works/pi-roam/v1/web/transcript";
import { type ReactNode, useEffect, useRef, useState } from "react";
import styles from "./split.module.css";
import "./zoom.module.css";
import { ZoomAnywhere } from "./zoom.tsx";

// The page's own maker of names: only this one makes side parts.
const split = plugin("yassimba.split-chat");

const labels = split.messages({
  en: {
    below: "Split chat below",
    right: "Split chat right",
    existing: "Or open a session",
    all: (count: number) => `Show all ${count}`,
    drop: "Open here",
    chat: "Chat",
    new: "New chat",
  },
  de: {
    below: "Chat unten teilen",
    right: "Chat rechts teilen",
    existing: "Oder eine Sitzung öffnen",
    all: (count: number) => `Alle ${count} anzeigen`,
    drop: "Hier öffnen",
    chat: "Chat",
    new: "Neuer Chat",
  },
});

type Direction = "below" | "right";
type Chat = SessionId | undefined;

// Pi names a tab by its address, so the address holds the pane's own id: with the chat's, starting one would open a
// second pane. The pane added from the "+" menu has no id.
const paneRoute: RouteShape<string> = {
  parse: (segments) => (segments.length > 1 ? undefined : { value: segments[0] ?? "", inner: [] }),
  format: (id) => (id === "" ? [] : [id]),
};

/** The chat each pane shows, kept across navigation and reloads. */
const chats = split.pageSlot<SessionId | null>("split-chat", {
  initial: null,
  stored: {
    version: 1,
    parse: (value) => (value === null || checkValue(SessionId, value) === undefined ? (value as SessionId | null) : undefined),
  },
});
const useChat = (session: SessionId, direction: Direction, id: string) => usePageSlot(chats, `${session}/${direction}/${id}`);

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

/** The sessions on this page, by which a closed pane is told from a page left. */
const onPage = new Set<SessionId>();

function ChatName({ session, value: id, onName, direction }: SideTabNameProps<string> & { direction: Direction }) {
  const { t } = useMessages(labels);
  const [chat, setChat] = useChat(session, direction, id);
  const held = useWorkspace(chat ?? undefined, info);
  const name = held.kind === "ready" ? held.held.data.info.name : undefined;
  useEffect(() => onName(name || t(chat ? "chat" : "new")), [name, chat, onName, t]);
  // The "+" menu always opens the same address, so that pane starts empty again once closed.
  useEffect(() => {
    if (id !== "") return;
    return () => void setTimeout(() => onPage.has(session) && setChat(null));
  }, [id, session, setChat]);
  return null;
}

/**
 * Runs `open`, which opens pane `id`, and puts that pane on the `direction` side of the group that has the focus now.
 * An observer hears of the pane before the browser paints it, so it never shows in the wrong place first.
 */
function openSplit(id: string, direction: Direction, open: () => void) {
  const from = document.querySelector<HTMLElement>("[data-coding-area] [data-pane-group][data-focused]")?.dataset.paneGroup;
  const observer = new MutationObserver(() => {
    const group = document.querySelector(`[data-pane-tab$="/${id}"]`)?.closest("[data-pane-group]");
    if (!group) return;
    observer.disconnect();
    splitFrom(from, group, direction);
  });
  observer.observe(document.body, { childList: true, subtree: true });
  // A phone shows one pane at a time, without groups.
  setTimeout(() => observer.disconnect(), 5000);
  open();
}

/**
 * Moves the shown pane of `group` to the `direction` side of group `from`. Pi places a new pane beside or under the
 * main chat and offers plugins no other place, so this drags the pane's tab to that edge, as a person would.
 */
function splitFrom(from: string | undefined, group: Element, direction: Direction) {
  const target = group.closest("[data-pane-layout]")?.querySelector(`[data-pane-group="${from}"]`) ?? group;
  const tabs = group.querySelectorAll("[data-pane-tab]");
  // Pi already gave it a group of its own next to the main chat.
  if (tabs.length === 1 && (target === group || target.querySelector('[data-pane-tab="transcript"]'))) return;
  const tab = group.querySelector<HTMLElement>('[data-pane-tab][data-active] [role="tab"]');
  const body = target.querySelector("[data-pane-body]")?.getBoundingClientRect();
  if (!tab || !body) return;
  const start = tab.getBoundingClientRect();
  const drag = (on: EventTarget, type: string, clientX: number, clientY: number) =>
    on.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: -1, button: 0, clientX, clientY }));
  // Pi splits at an edge within a quarter of it. Closer in, the divider would take the drop.
  const [across, down] = direction === "below" ? [0.5, 0.9] : [0.9, 0.5];
  const end = [body.left + body.width * across, body.top + body.height * down] as const;
  // The browser refuses to capture a pointer that isn't there.
  tab.setPointerCapture = () => {};
  try {
    drag(tab, "pointerdown", start.left, start.top);
    drag(window, "pointermove", ...end);
    drag(window, "pointerup", ...end);
  } finally {
    Reflect.deleteProperty(tab, "setPointerCapture");
  }
}

function SplitChat({ session, route, direction }: SidePartProps<string> & { direction: Direction }) {
  const own = useWorkspace(session, info);
  const place = own.kind === "ready" ? own.held.data.info.parent : undefined;
  const id = route.value;
  const [chat, open] = useChat(session, direction, id);
  const target = chat ?? undefined;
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

// Adds the "Split chat" panes and their commands to a session.
export default defineFacet((_host, self) => {
  self.contribute(Translations, labels.translations);
  pageHold(self, ZoomAnywhere);
  const parts = [];
  for (const [direction, placement, key] of [
    ["below", "below", "ctrl+space shift+'"],
    ["right", "grouped", "ctrl+space shift+5"],
  ] as const) {
    const title = labels.message(direction);
    const action = { id: split.id(`split-${direction}`), title, keys: [key] };
    command(self, action);
    parts.push(
      sidePart({
        token: split.sidePart<string>(`chat-${direction}`),
        route: paneRoute,
        title,
        placement,
        tabs: "each",
        icon: ChatBubbleIcon,
        tabName: (props) => <ChatName {...props} direction={direction} />,
        component: (props) => <SplitChat {...props} direction={direction} />,
        keepMounted: true,
        commands: function SplitCommand({ session, open }) {
          useCommand(action, () => {
            const id = Date.now().toString(36);
            openSplit(id, direction, () => open(id));
          });
          useEffect(() => {
            onPage.add(session);
            return () => void onPage.delete(session);
          }, [session]);
          return null;
        },
      }),
    );
  }
  self.contribute(SessionParts, parts);
});
