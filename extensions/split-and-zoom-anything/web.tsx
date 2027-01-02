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
import { PaneLayout, PaneTabBar } from "@earendil-works/pi-roam/v1/web/layout";
import { droppedMentions } from "@earendil-works/pi-roam/v1/web/mentions";
import { TimeAgo } from "@earendil-works/pi-roam/v1/web/sessions";
import { SessionParts, SessionSideProvider, type SidePartProps, type SideTabNameProps, sidePart } from "@earendil-works/pi-roam/v1/web/transcript";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { ThemeProvidesPaneGrid, withPaneGrid } from "../loom-theme/pane-grid.tsx";
import { standIn } from "../loom-theme/stand-in.ts";
import { withButtons } from "./buttons.tsx";
import { keepPlace } from "./keep-place.ts";
import { messages } from "./messages.ts";
import { type Direction, putNextViewIfPaneInUse } from "./next-view.ts";
import "./panes.css";
import { PaneKeys } from "./pane-keys.ts";
import { split } from "./plugin.ts";
import { hideBarsWhileReading } from "./reading.ts";
import styles from "./split.module.css";
import { ZoomAnywhere } from "./zoom.tsx";

type Chat = SessionId | undefined;

// Pi identifies a tab by its address, so the address holds the pane's own id. With the chat's id, starting a chat would
// open a second pane. The pane from the "+" menu has no id.
const paneRoute: RouteShape<string> = {
  parse: (segments) => (segments.length > 1 ? undefined : { value: segments[0] ?? "", inner: [] }),
  format: (id) => (id === "" ? [] : [id]),
};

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

function ExistingSessions({ place, own, onPick }: { place: WorkspaceId; own: SessionId; onPick: (id: SessionId) => void }) {
  const { t } = useMessages(messages);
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

function SessionDrop({ own, target, onDrop }: { own: SessionId; target: Chat; onDrop: (id: SessionId) => void }) {
  const { t } = useMessages(messages);
  const [dragged, setDragged] = useState<Chat>();
  const [over, setOver] = useState(false);
  useEffect(() => {
    // Browsers give a drag's data only at its start and at the drop.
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

const shownSessions = new Set<SessionId>();

function ChatName({ session, value: id, onName, direction }: SideTabNameProps<string> & { direction: Direction }) {
  const { t } = useMessages(messages);
  const [chat, setChat] = useChat(session, direction, id);
  const held = useWorkspace(chat ?? undefined, info);
  const name = held.kind === "ready" ? held.held.data.info.name : undefined;
  useEffect(() => onName(name || t(chat ? "chat" : "new")), [name, chat, onName, t]);
  // The "+" menu always opens the same address, so empty its pane when it closes.
  useEffect(() => {
    if (id !== "") return;
    return () => void setTimeout(() => shownSessions.has(session) && setChat(null));
  }, [id, session, setChat]);
  return null;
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

function Panes() {
  useEffect(keepPlace, []);
  useEffect(hideBarsWhileReading, []);
  return null;
}

export default defineFacet((host, self) => {
  standIn(host, split.id("buttons"), PaneTabBar, withButtons);
  standIn(host, split.id("panes"), PaneLayout, withPaneGrid, ThemeProvidesPaneGrid);
  pageHold(self, Panes);
  pageHold(self, PaneKeys);
  self.contribute(Translations, messages.translations);
  pageHold(self, ZoomAnywhere);
  const parts = [];
  for (const [direction, placement, key] of [
    ["below", "below", "ctrl+space shift+'"],
    ["right", "grouped", "ctrl+space shift+5"],
  ] as const) {
    const title = messages.message(direction === "below" ? "chatBelow" : "chatRight");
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
            putNextViewIfPaneInUse(direction);
            open(id);
          });
          useEffect(() => {
            shownSessions.add(session);
            return () => void shownSessions.delete(session);
          }, [session]);
          return null;
        },
      }),
    );
  }
  self.contribute(SessionParts, parts);
});
