import { type Context, formatTime, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useLocate, useMessages } from "@earendil-works/pi-roam/v1/web";
import { usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import { useEffect, useState } from "react";
import { messages } from "../messages.ts";
import { FOREVER, Level, Muted, mutedUntil, PausedUntil, withMute } from "./choices.ts";

/** The longest a browser timer can wait. */
const TIMER_MAX = 2 ** 31 - 1;

export function useChoices() {
  const [level, setLevel] = usePreference(Level);
  const [paused, setPaused] = usePreference(PausedUntil);
  const [muted, setMuted] = usePreference(Muted);
  const [now, setNow] = useState(Date.now);
  const next = Math.min(...[paused, ...Object.values(muted)].filter((end) => end > now));
  useEffect(() => {
    if (next - Date.now() > TIMER_MAX) return;
    const timer = setTimeout(() => setNow(Date.now()), next - Date.now());
    return () => clearTimeout(timer);
  }, [next]);
  return {
    level,
    setLevel,
    pausedUntil: paused > now ? paused : 0,
    setPaused,
    mutedPlaces: (Object.keys(muted) as WorkspaceId[]).filter((place) => (muted[place] ?? 0) > now),
    loudPlaces: (Object.keys(muted) as WorkspaceId[]).filter((place) => muted[place] === 0),
    mutedUntil: (path: readonly WorkspaceId[]) => mutedUntil(muted, path, now),
    mute: (path: readonly WorkspaceId[], until: number, ctx: Context) => setMuted(withMute(muted, path, until, Date.now()), ctx),
  };
}

export function usePlaces(workspace: WorkspaceId | undefined) {
  const located = useLocate(workspace && { kind: "workspace", workspace });
  return located.kind === "ready" ? located.path.toReversed() : [];
}

export function useUntil() {
  const { t } = useMessages(messages);
  return (end: number) => {
    if (end === FOREVER) return t("untilUnmuted");
    const today = new Date().toDateString() === new Date(end).toDateString();
    return t("until", formatTime(end, today ? { timeStyle: "short" } : { weekday: "short", hour: "numeric", minute: "2-digit" }));
  };
}
