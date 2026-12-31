import { type EpochMs, PI_WORKSPACE } from "@earendil-works/pi-roam/v1";
import { useAction, useSelection } from "@earendil-works/pi-roam/v1/web";
import { createContext, useEffect, useMemo } from "react";
import { askingOf, statusOf, useRequests } from "../whiteboard/asking.ts";
import { LiveSessions } from "./contract.ts";
import type { LiveChat } from "./src/place.ts";

/** An older failure or unread answer is history: it would otherwise count as "needs you" for ever. */
const NEWS_MS = 7 * 24 * 60 * 60_000;

export type LiveChats = ReadonlyMap<string, LiveChat>;
export const Live = createContext<LiveChats>(new Map());

/** The chats that work, failed, have a new answer or need the person. */
export function useLiveChats(): LiveChats {
  const requests = useRequests();
  const list = useSelection(LiveSessions, { workspace: PI_WORKSPACE, screen: LiveSessions.name });
  const { overlap } = useAction();
  const { rows, more } = list.kind === "ready" ? { rows: list.rows, more: list.moreAfter ? list.more : undefined } : {};
  useEffect(() => {
    const last = rows?.at(-1);
    if (more && last && isNews(last.touchedAt)) void overlap((ctx) => more(ctx));
  }, [rows, more, overlap]);
  return useMemo(() => {
    const shown = (rows ?? []).filter(({ row, attention, touchedAt }) => attention === "working" || requests.has(row) || isNews(touchedAt));
    const asking = askingOf(shown, requests);
    const chats = new Map<string, LiveChat>(
      shown.map(({ row, name, parent, attention }) => [row, { session: row, status: statusOf(attention, asking.get(row)?.why), name, parent }]),
    );
    for (const session of requests.keys()) if (!chats.has(session)) chats.set(session, { session, status: "needs-you", name: "", parent: "" });
    return chats;
  }, [rows, requests]);
}

const isNews = (at: EpochMs) => Date.now() - at < NEWS_MS;
