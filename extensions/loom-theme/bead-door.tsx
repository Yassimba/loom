// Opens a bead beside its chat after a click on the bead's icon in the sidebar. The sidebar is outside the chat, and only something
// inside it can open a pane there, so the click leaves the bead here and the chat picks it up once it is on screen.

import { type SessionId, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useSyncExternalStore } from "react";
import { BeadsPaneToken } from "../beads/contract.web.ts";

type Asked = { readonly session: SessionId; readonly bead: string };

let asked: Asked | undefined;
const listeners = new Set<() => void>();

function ask(next: Asked | undefined): void {
  asked = next;
  for (const changed of [...listeners]) changed();
}

const subscribe = (changed: () => void) => {
  listeners.add(changed);
  return () => listeners.delete(changed);
};

export const openBead = (chat: WorkspaceId, bead: string) => ask({ session: sessionOf(chat), bead });

export function BeadDoor({ session }: { readonly session: SessionId }) {
  const side = useSessionSide();
  const next = useSyncExternalStore(subscribe, () => asked);
  useEffect(() => {
    if (side === undefined || next === undefined || next !== asked || next.session !== session) return;
    ask(undefined);
    side.open(BeadsPaneToken, next.bead);
  }, [side, next, session]);
  return null;
}
