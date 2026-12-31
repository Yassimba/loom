import { int, map, oneOf, type Static, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { personTags } from "../plugin.ts";

export const LEVELS = ["all", "needed", "none"] as const;
const LevelSchema = oneOf(...LEVELS);
export const Level = personTags.preference("notify-about", { version: 1, schema: LevelSchema, default: "needed" });

export const PausedUntil = personTags.preference("paused-until", { version: 1, schema: int(), default: 0 });

export const Muted = personTags.preference("muted", { version: 1, schema: map(int()), default: {} });

type MutedPlaces = Readonly<Record<string, number>>;
export type Choices = { level: Static<typeof LevelSchema>; pausedUntil: number; muted: MutedPlaces };

/** The latest date JavaScript allows. */
export const FOREVER = 8_640_000_000_000_000;

export type News = { kind: "tag" | "needed" | "done"; path: readonly WorkspaceId[]; bell?: boolean };

export function rings({ level, pausedUntil, muted }: Choices, { kind, path, bell }: News, now: number): boolean {
  if (pausedUntil > now) return false;
  if (bell) return true;
  if (level === "none") return false;
  if (kind === "tag") return true;
  if (mutedUntil(muted, path, now) > 0) return false;
  return kind === "needed" || level === "all";
}

export function mutedUntil(muted: MutedPlaces, path: readonly WorkspaceId[], now: number): number {
  const closest = path.find((place) => muted[place] === 0 || (muted[place] ?? 0) > now);
  return closest ? (muted[closest] ?? 0) : 0;
}

export function withMute(muted: MutedPlaces, path: readonly WorkspaceId[], until: number, now: number): Record<string, number> {
  const [place, ...around] = path;
  const kept = Object.fromEntries(Object.entries(muted).filter(([key, end]) => key !== place && (end === 0 || end > now)));
  const next = place && (until > 0 || mutedUntil(kept, around, now) > 0) ? { ...kept, [place]: until } : kept;
  return Object.values(next).some((end) => end > 0) ? next : {};
}

export const inAnHour = (now: number) => now + 60 * 60 * 1000;
export const tomorrowMorning = (now: number) => new Date(now).setHours(24 + 8, 0, 0, 0);
