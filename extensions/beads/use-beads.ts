// What every part of the page reads: the beads of all projects, read again while somebody looks.
import { type PlainAccess, useAction, useHeld, useMe } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useEffectEvent } from "react";
import { type Bead, Beads } from "./contract.ts";

/** All that a list shows. */
export const LIST = ["machine", "program", "projects", "beads", "readAt"] as const;
/** Costs three file times for each project: br runs only after a write. */
const POLL_MS = 4_000;
/** For what is on every page and only asks whether there are beads at all. */
export const RARELY_MS = 60_000;

export type Doing = PlainAccess<typeof Beads>;

export function useOwner(): boolean {
  const me = useMe();
  return me?.kind === "person" && me.owner;
}

/** `read`: only what the caller uses, as each change of it draws the caller again. */
export function useBeads<const R extends readonly (typeof LIST)[number][]>(read: R, every = POLL_MS) {
  const hold = useHeld(Beads, {}, read);
  const poll = useAction();
  const plain = hold.kind === "ready" ? hold.held.plain : undefined;
  const again = useEffectEvent(() => {
    if (document.visibilityState !== "hidden" && plain) void poll.overlap((ctx) => plain.refresh({}, ctx));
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

export const keyOf = ({ project, id }: Pick<Bead, "project" | "id">) => `${project}\n${id}`;

export function matches(query: string, bead: Bead, project: string): boolean {
  const text = [bead.id, bead.title, bead.type, `p${bead.priority}`, project, ...bead.labels].join(" ").toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word));
}
