import { ButtonLink } from "@earendil-works/elanor-react";
import { defineFacet, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ArrowBackIcon, homePath, pageHold, useLinkHref, useLinks, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { TitleBarItem } from "@earendil-works/pi-roam/v1/web/chrome";
import { type Route, useRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { useEffect } from "react";

export default defineFacet((_host, self) => pageHold(self, BackToChat));

type Chat = { readonly workspace: WorkspaceId; readonly address: string };

// The tab's own storage: applying plugins reloads the page, and another tab has a chat of its own.
const LAST_CHAT = "yassimba.back-to-chat.last";
const INFO = ["info"] as const;

function BackToChat() {
  const route = useRoute();
  const linkHref = useLinkHref();
  const links = useLinks();
  const place = isAway(route) || route.kind !== "target" ? undefined : route.target.workspace;
  const shown = useWorkspace(place, INFO);
  const isChat = shown.kind === "ready" && shown.held.data.info.kind === SessionWorkspace.name;
  useEffect(() => {
    if (!isChat || route.kind !== "target") return;
    const address = links.href(route.target, { kind: "piece", piece: route.piece });
    sessionStorage.setItem(LAST_CHAT, JSON.stringify({ workspace: route.target.workspace, address } satisfies Chat));
  }, [isChat, route, links]);

  const last = isAway(route) ? lastChat() : undefined;
  const chat = useWorkspace(last?.workspace, INFO);
  if (!isAway(route)) return null;
  const isGone = chat.kind === "unavailable";
  return (
    <TitleBarItem id="yassimba.back-to-chat.button">
      <ButtonLink
        data-back-to-chat=""
        density="compact"
        hierarchy="tertiary"
        href={last === undefined || isGone ? linkHref(homePath([], CodingApp)) : last.address}
        iconStart={<ArrowBackIcon />}
        title={chat.kind === "ready" && !isGone ? chat.held.data.info.name : undefined}
      >
        Back to chat
      </ButtonLink>
    </TitleBarItem>
  );
}

/** Whether the page shows something else than the coding app's own screens, which have the chats beside them. */
function isAway(route: Route): boolean {
  if (route.kind === "home") return route.app?.app !== CodingApp || route.piece[0] === "~settings";
  if (route.kind !== "target") return false;
  return route.face.kind === "settings" || (route.target.kind === "workspace" && route.piece[0] === "~settings");
}

function lastChat(): Chat | undefined {
  const stored = sessionStorage.getItem(LAST_CHAT);
  return stored === null ? undefined : (JSON.parse(stored) as Chat);
}
