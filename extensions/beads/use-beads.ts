import { type PlainAccess, useAction, useHeld, useMe } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useEffectEvent } from "react";
import { type Bead, Beads, type Group } from "./contract.ts";
import type { Section } from "./src/place.ts";

export const LIST = ["machine", "program", "projects", "beads", "readAt"] as const;
export const POLL_MS = 4_000;
export const RARELY_MS = 60_000;

export type Doing = PlainAccess<typeof Beads>;

export function useOwner(): boolean {
  const me = useMe();
  return me?.kind === "person" && me.owner;
}

let lastPoll = 0;

export function useBeads<const R extends readonly (typeof LIST)[number][]>(read: R, every = POLL_MS, how: "own" | "shared" = "own") {
  const hold = useHeld(Beads, {}, read);
  const poll = useAction();
  const plain = hold.kind === "ready" ? hold.held.plain : undefined;
  const again = useEffectEvent(() => {
    if (document.visibilityState === "hidden" || !plain) return;
    if (how === "shared" && Date.now() - lastPoll < every / 2) return;
    lastPoll = Date.now();
    void poll.overlap((ctx) => plain.refresh({}, ctx));
  });
  const ready = plain !== undefined;
  useEffect(() => {
    if (!ready) return;
    const now = () => again();
    now();
    const timer = setInterval(now, every);
    document.addEventListener("visibilitychange", now);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", now);
    };
  }, [ready, every]);
  return { hold, error: poll.error };
}

/** A bead with the group that the page shows it in. */
export type Placed = Bead & { readonly section: Section };

export const keyOf = ({ project, id }: Pick<Bead, "project" | "id">) => `${project}\n${id}`;

export function matches(query: string, bead: Bead, project: string): boolean {
  const text = [bead.id, bead.title, bead.type, `p${bead.priority}`, project, ...bead.labels].join(" ").toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word));
}

const ORDER: readonly Group[] = ["you", "working", "ready", "blocked", "later", "done"];
export const byNeed = (a: Bead, b: Bead) => ORDER.indexOf(a.group) - ORDER.indexOf(b.group) || a.priority - b.priority;
