// The way back to the last chat, from a page that is not the coding app: Home, Plugins, settings or another app.
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { homePath, useLinkHref, useLinks, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { type Route, useRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { useEffect } from "react";

type Chat = { readonly workspace: WorkspaceId; readonly address: string };

// The tab's own storage: applying plugins reloads the page, and another tab has a chat of its own.
const LAST_CHAT = "yassimba.loom-theme.last-chat";
const INFO = ["info"] as const;

/** `undefined` in the coding app itself, which has the chats beside it. Without a last chat, it goes to their overview.
 * `inCoding` is true on the coding app's settings. */
export function useWayBack(): { readonly label: string; readonly href: string; readonly inCoding: boolean } | undefined {
  const route = useRoute();
  const links = useLinks();
  const link = useLinkHref();
  const away = isAway(route);
  const shown = useWorkspace(away || route.kind !== "target" ? undefined : route.target.workspace, INFO);
  const isChat = shown.kind === "ready" && shown.held.data.info.kind === SessionWorkspace.name;
  useEffect(() => {
    if (!isChat || route.kind !== "target") return;
    const address = links.href(route.target, { kind: "piece", piece: route.piece });
    sessionStorage.setItem(LAST_CHAT, JSON.stringify({ workspace: route.target.workspace, address } satisfies Chat));
  }, [isChat, route, links]);

  const last = away ? lastChat() : undefined;
  const chat = useWorkspace(last?.workspace, INFO);
  if (!away) return undefined;
  const inCoding = route.kind !== "home" || route.app?.app === CodingApp;
  if (last === undefined || chat.kind === "unavailable") return { label: "Back to your chats", href: link(homePath([], CodingApp)), inCoding };
  return { label: chat.kind === "ready" ? `Back to ${chat.held.data.info.name}` : "Back to your chat", href: last.address, inCoding };
}

function isAway(route: Route): boolean {
  if (route.kind === "home") return route.app?.app !== CodingApp || route.piece[0] === "~settings";
  if (route.kind !== "target") return false;
  return route.face.kind === "settings" || (route.target.kind === "workspace" && route.piece[0] === "~settings");
}

function lastChat(): Chat | undefined {
  const stored = sessionStorage.getItem(LAST_CHAT);
  return stored === null ? undefined : (JSON.parse(stored) as Chat);
}
