import { type EpochMs, PI_WORKSPACE, type RequestId, RequestInbox, type SelectionRow } from "@earendil-works/pi-roam/v1";
import { useAction, useHeld, useSelection } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useMemo, useState } from "react";
import { StoppedSessions } from "./contract.ts";
import { whiteboard } from "./plugin.ts";

const REVISION = ["revision"] as const;
const PAGE = 100;

export type Why = "needs-you" | "failed" | "new-answer";
export type Asking = { readonly why: Why; readonly since: EpochMs };

export const WORDS = { "needs-you": "needsYou", failed: "failedRun", working: "working", "new-answer": "newAnswer" } as const;
export type Status = keyof typeof WORDS | "quiet";

export const statusOf = (attention: string | undefined, why: Why | undefined): Status =>
  why === "needs-you" ? why : attention === "failed" || attention === "working" ? attention : why === "new-answer" ? why : "quiet";

export function useAsking(): ReadonlyMap<string, Asking> {
  const requests = useRequests();
  const stopped = useSelection(StoppedSessions, { workspace: PI_WORKSPACE, screen: whiteboard.id("board") });
  const rows = stopped.kind === "ready" ? stopped.rows : undefined;
  return useMemo(() => askingOf(rows ?? [], requests), [rows, requests]);
}

type Row = Pick<SelectionRow, "row" | "attention" | "summary" | "touchedAt">;

export function askingOf(rows: readonly Row[], requests: ReadonlyMap<string, EpochMs>): ReadonlyMap<string, Asking> {
  const asking = new Map<string, Asking>();
  for (const { row, attention, summary, touchedAt } of rows) {
    if (attention === "working") continue;
    const answeredAt = summary?.answeredAt;
    if (attention === "failed") asking.set(row, { why: "failed", since: touchedAt });
    else asking.set(row, { why: "new-answer", since: typeof answeredAt === "number" ? (answeredAt as EpochMs) : touchedAt });
  }
  for (const [session, since] of requests) asking.set(session, { why: "needs-you", since });
  return asking;
}

export function useRequests(): ReadonlyMap<string, EpochMs> {
  const hold = useHeld(RequestInbox, {}, REVISION);
  const held = hold.kind === "ready" ? hold.held : undefined;
  const revision = held?.data.revision;
  const { overlap } = useAction(held);
  const [requests, setRequests] = useState<ReadonlyMap<string, EpochMs>>(new Map());
  useEffect(() => {
    if (!held) return;
    let current = true;
    void overlap(async (ctx) => {
      const found = new Map<string, EpochMs>();
      let after: RequestId | undefined;
      do {
        const page = await held.plain.actionablePage({ limit: PAGE, ...(after === undefined ? {} : { after }) }, ctx);
        for (const { conversation, workspace, raisedAt } of page.rows) {
          const session = conversation?.session ?? workspace;
          found.set(session, Math.min(raisedAt, found.get(session) ?? raisedAt) as EpochMs);
        }
        after = page.next;
      } while (after !== undefined && current);
      return found;
    }).then((read) => {
      if (current && read.kind === "done") setRequests(read.value);
    });
    return () => {
      current = false;
    };
  }, [held, revision, overlap]);
  return requests;
}
