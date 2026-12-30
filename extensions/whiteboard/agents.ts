// What the agents of a session do now, for its marker on a board and for Agent Graph.
import type { MessagesOf, SessionId, Translator } from "@earendil-works/pi-roam/v1";
import type { ConversationInfo, RunState } from "@earendil-works/pi-roam/v1/sessions";
import { useSessionAgent } from "@earendil-works/pi-roam/v1/web/sessions";
import { useMemo } from "react";
import type { messages } from "./messages.ts";

type T = Translator<typeof messages.namespace, MessagesOf<typeof messages>>;
export type Agents = { readonly main: RunState | undefined; readonly subagents: readonly ConversationInfo[] };

const READ = ["conversations", "subagents", "main"] as const;

/** `undefined` until it is known; nobody at work for who may not see it. */
export function useAgents(session: SessionId): Agents | undefined {
  const hold = useSessionAgent(session, READ);
  const data = hold.kind === "ready" ? hold.held.data : undefined;
  const loading = hold.kind === "loading";
  const all = data?.conversations.rows;
  const subagents = data?.subagents.rows;
  const main = data?.main;
  return useMemo(
    () => (loading ? undefined : { main: all?.find(({ conversation }) => conversation === main)?.run, subagents: subagents ?? [] }),
    [loading, all, subagents, main],
  );
}

export function doing(run: RunState | undefined, t: T): string | undefined {
  if (run?.kind !== "busy") return undefined;
  const step = run.work?.step;
  if (step?.kind === "tools" && step.names.length > 0) return t("runs", step.names.map((name) => name.split("__").at(-1)).join(", "));
  return step?.kind === "thinking" || step?.kind === "compacting" ? t(step.kind) : t("working");
}

/** Like "running bash · 2 subagents". */
export function workWords(agents: Agents | undefined, t: T): string {
  const busy = agents?.subagents.filter(({ run }) => run.kind === "busy").length ?? 0;
  return [doing(agents?.main, t), busy > 0 && t("subagents", busy)].filter(Boolean).join(" · ") || t("working");
}
