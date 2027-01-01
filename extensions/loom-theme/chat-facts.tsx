// What the sidebar's rows show about a chat and Pi's rows don't know: its beads, and whether it waits for the person. Read once
// for the whole sidebar.

import { useEffect, useSyncExternalStore } from "react";
import type { Bead } from "../beads/contract.ts";
import { byNeed, RARELY_MS, useBeads, useOwner } from "../beads/use-beads.ts";
import { useRequests } from "../whiteboard/asking.ts";

type Facts = { readonly beads: ReadonlyMap<string, readonly Bead[]>; readonly asking: ReadonlySet<string> };

const BEADS = ["beads"] as const;
const NONE: readonly Bead[] = [];

let facts: Facts = { beads: new Map(), asking: new Set() };
const listeners = new Set<() => void>();

function tell(change: Partial<Facts>): void {
  facts = { ...facts, ...change };
  for (const changed of [...listeners]) changed();
}

const subscribe = (changed: () => void) => {
  listeners.add(changed);
  return () => listeners.delete(changed);
};

/** The chat's beads. The one that needs work most comes first. */
export const useChatBeads = (chat: string) => useSyncExternalStore(subscribe, () => facts.beads.get(chat) ?? NONE);
export const useAsks = (chat: string) => useSyncExternalStore(subscribe, () => facts.asking.has(chat));

export function ChatFacts() {
  const requests = useRequests();
  const owner = useOwner();
  useEffect(() => tell({ asking: new Set(requests.keys()) }), [requests]);
  return owner ? <BeadFacts /> : null;
}

function BeadFacts() {
  const { hold } = useBeads(BEADS, RARELY_MS, "shared");
  const beads = hold.kind === "ready" ? hold.held.data.beads : undefined;
  useEffect(() => {
    const byChat = new Map<string, Bead[]>();
    for (const bead of [...(beads ?? [])].sort(byNeed)) for (const chat of bead.sessions) byChat.set(chat, [...(byChat.get(chat) ?? []), bead]);
    tell({ beads: byChat });
  }, [beads]);
  return null;
}
