import { checkValue, type FacetSelf, SessionId, Translations } from "@earendil-works/pi-roam/v1";
import { SessionView } from "@earendil-works/pi-roam/v1/transcript";
import {
  ChatBubbleIcon,
  CommandScope,
  command,
  ErrorLine,
  HostedView,
  NotAvailable,
  plugin,
  type RouteShape,
  useCommand,
  useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { StartComposer } from "@earendil-works/pi-roam/v1/web/coding";
import { SessionParts, SessionSideProvider, type SidePartProps, type SideTabNameProps, sidePart } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useRef } from "react";
import "./zoom.module.css";

// The page's own maker of Loom's names: only this one makes side parts.
const loom = plugin("yassimba.loom");

const labels = loom.messages({
  en: { below: "Split chat below", right: "Split chat right" },
  de: { below: "Chat unten teilen", right: "Chat rechts teilen" },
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
  const start = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = start.current;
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

  if (target !== undefined) {
    return (
      <SessionSideProvider value={undefined}>
        <HostedView key={target} target={{ kind: "workspace", workspace: target }} view={SessionView} piece={[]} onPiece={() => {}} />
      </SessionSideProvider>
    );
  }
  if (own.kind === "loading") return null;
  if (own.kind === "failed") return <ErrorLine text={own.error} />;
  if (!place) return <NotAvailable />;
  return (
    <CommandScope>
      <div ref={start} style={{ height: "100%", overflow: "auto", display: "grid", alignItems: "safe center", gridTemplateColumns: "minmax(0, 1fr)" }}>
        <StartComposer place={place} onStarted={(id) => route.replace(id)} />
      </div>
    </CommandScope>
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
