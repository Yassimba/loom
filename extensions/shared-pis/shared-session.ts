import { rankLabel } from "@earendil-works/pi-roam/v1/mentions";
import type { RemoteSession, SharedPi, SharedSession } from "./contract.ts";

export type Match = { at: SharedSession; name: string; hint: string; score: number };

/** The scores Pi lists for its own sessions: a word, its start or a part of it, never letters merely in order. */
const MATCH_MIN = 50;
const SHOWN = 20;

/** The shared sessions whose name, project or owner matches `query`, the best and then the newest first. */
export function matching(pis: readonly SharedPi[], query: string): Match[] {
  const found = pis.flatMap(({ pi, owner, sessions }) =>
    sessions
      .filter(({ name }) => name)
      .map((row: RemoteSession) => ({
        at: { pi, session: row.session },
        name: row.name,
        hint: row.project ? `${owner} › ${row.project.name}` : owner,
        touchedAt: row.touchedAt,
        score: query.trim() ? Math.max(...[row.name, row.project?.name ?? "", owner].map((words) => rankLabel(query, words))) : MATCH_MIN,
      })),
  );
  return (
    found
      .filter(({ score }) => score >= MATCH_MIN)
      .sort((a, b) => b.score - a.score || b.touchedAt - a.touchedAt)
      .slice(0, SHOWN)
      // Pi orders equal scores by name: a hair less for each keeps the newest first.
      .map(({ at, name, hint, score }, i) => ({ at, name, hint, score: score - i / 1000 }))
  );
}

export const isWorking = (sessions: readonly Pick<RemoteSession, "attention">[]) => sessions.some(({ attention }) => attention === "working");

/** What the line of a folder says at its end. */
export function folderEnd(status: SharedPi["status"], sessions: readonly Pick<RemoteSession, "attention">[], open: boolean) {
  if (status !== "online") return status;
  if (!sessions.length) return "nothing";
  return !open && isWorking(sessions) ? "working" : undefined;
}

export type Places = Readonly<Record<string, string>>;

/** What names a place in what a view asks for. The other values may be anything, and must never choose a Pi. */
const NAMES_A_PLACE = ["workspace", "session", "under"] as const;
/** The Pi that `params` name a place of. */
export function piIn(params: unknown, places: Places): string | undefined {
  if (typeof params !== "object" || params === null) return undefined;
  const named = params as Readonly<Record<string, unknown>>;
  // The first one named decides: a place of this Pi stays here, whatever comes after it.
  const place = NAMES_A_PLACE.map((name) => named[name]).find((value) => typeof value === "string" && value !== "");
  return typeof place === "string" && Object.hasOwn(places, place) ? places[place] : undefined;
}

const PLACE_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
/**
 * Which Pi each place is on, of the places each Pi says it has. No Pi gets one that is no id, or that another says it
 * has too: what the owner writes there would go to the wrong person.
 */
export function placesOf(said: Readonly<Record<string, readonly string[]>>): Places {
  const rows = Object.entries(said).flatMap(([pi, places]) => [...new Set(places)].map((place) => [place, pi] as const));
  const times = Map.groupBy(rows, ([place]) => place);
  return Object.fromEntries(rows.filter(([place]) => PLACE_ID.test(place) && times.get(place)?.length === 1));
}

/** Which Pi each place is on now. One that is away, or not looked for yet, still has the places it had. */
export function placesNow(before: Places, now: Places, pis: readonly Pick<SharedPi, "pi" | "status">[]): Places {
  const gone = (pi: string) => (pis.length ? (pis.find((row) => row.pi === pi)?.status ?? "online") === "online" : false);
  return { ...Object.fromEntries(Object.entries(before).filter(([, pi]) => !gone(pi))), ...now };
}
