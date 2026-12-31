import { rankLabel } from "@earendil-works/pi-roam/v1/mentions";
import type { RemoteSession, SharedPi, SharedSession } from "./contract.ts";
import type { PiState } from "./remote-pi.ts";

export type Match = { at: SharedSession; name: string; hint: string; score: number };

/** Pi's own minimum score: at least part of a word must match. */
const MATCH_MIN = 50;
const SHOWN = 20;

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
      // Pi sorts equal scores by name. A tiny difference keeps the newest first.
      .map(({ at, name, hint, score }, i) => ({ at, name, hint, score: score - i / 1000 }))
  );
}

export const isWorking = (sessions: readonly Pick<RemoteSession, "attention">[]) => sessions.some(({ attention }) => attention === "working");

export function folderEnd(status: SharedPi["status"], sessions: readonly Pick<RemoteSession, "attention">[], open: boolean) {
  if (status !== "online") return status;
  if (!sessions.length) return "nothing";
  return !open && isWorking(sessions) ? "working" : undefined;
}

export type Places = Readonly<Record<string, string>>;

const NAMES_A_PLACE = ["workspace", "session", "under"] as const;
export function piIn(params: unknown, places: Places): string | undefined {
  if (typeof params !== "object" || params === null) return undefined;
  const named = params as Readonly<Record<string, unknown>>;
  const place = NAMES_A_PLACE.map((name) => named[name]).find((value) => typeof value === "string" && value !== "");
  return typeof place === "string" && Object.hasOwn(places, place) ? places[place] : undefined;
}

const PLACE_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
export function undisputed(states: readonly PiState[]): { pis: SharedPi[]; places: Places } {
  const claims = states.flatMap(({ pi, claims }) => claims.filter((place) => PLACE_ID.test(place)).map((place) => [place, pi] as const));
  const byPlace = Map.groupBy(claims, ([place]) => place);
  const places = Object.fromEntries(claims.filter(([place]) => byPlace.get(place)?.length === 1));
  return {
    pis: states.map(({ claims: _claims, ...row }) => ({ ...row, sessions: row.sessions.filter(({ session }) => places[session] === row.pi) })),
    places,
  };
}

/** A Pi's answer to a search can name any session, also one that another Pi claims. */
export function hitsIn<Hit extends { session: string }>(sessions: readonly Pick<RemoteSession, "session">[], hits: readonly Hit[]): Hit[] {
  const listed = new Set<string>(sessions.map(({ session }) => session));
  return hits.filter(({ session }) => listed.has(session));
}

export function placesNow(before: Places, now: Places, pis: readonly Pick<SharedPi, "pi" | "status">[]): Places {
  const gone = (pi: string) => (pis.length ? (pis.find((row) => row.pi === pi)?.status ?? "online") === "online" : false);
  return { ...Object.fromEntries(Object.entries(before).filter(([, pi]) => !gone(pi))), ...now };
}
