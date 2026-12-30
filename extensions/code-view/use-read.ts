// Reads something from `source` once it is there, and again when `key` changes. The last answer stays until the next one.
import { type Context, type SessionId, withAbortSignal } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useSessionAgent } from "@earendil-works/pi-roam/v1/web/sessions";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { messages } from "./messages.ts";

export type Read<T> = { readonly value?: T; readonly error?: string };
type Source<S> =
  | { readonly kind: "loading" }
  | { readonly kind: "unavailable"; readonly why: string | undefined }
  | { readonly kind: "failed"; readonly error: string }
  | { readonly kind: "ready"; readonly held: { readonly plain: S } };

/** Without a key it reads nothing. */
export function useRead<S, T>(source: Source<S>, key: string | undefined, read: (source: S, ctx: Context) => Promise<T>): Read<T> {
  const { t } = useMessages(messages);
  const action = useAction();
  const [answer, setAnswer] = useState<Read<T>>({});
  const ask = useEffectEvent(async (signal: AbortSignal) => {
    if (source.kind !== "ready") return;
    const result = await action.overlap((ctx) => read(source.held.plain, withAbortSignal(signal, ctx)));
    if (!signal.aborted) setAnswer(result.kind === "done" ? { value: result.value } : { error: result.error });
  });
  const isReady = source.kind === "ready";
  useEffect(() => {
    if (!isReady || key === undefined) return;
    const left = new AbortController();
    void ask(left.signal);
    return () => left.abort();
  }, [key, isReady]);
  if (source.kind === "failed") return { error: source.error };
  if (source.kind === "unavailable") return { error: source.why ?? t("unavailable") };
  return answer;
}

/** For what is only asked, never followed. */
export const NO_FIELDS = [] as const;
const CONVERSATIONS = ["conversations"] as const;

/** `turns` rises each time the agent is done with one: its edits are on disk then. */
export function useTurns(session: SessionId, conversation: ConversationKey): { readonly turns: number; readonly isBusy: boolean } {
  const agent = useSessionAgent(session, CONVERSATIONS);
  const rows = agent.kind === "ready" ? agent.held.data.conversations.rows : undefined;
  const isBusy = rows?.find((row) => row.conversation === conversation)?.run.kind === "busy";
  const [turns, setTurns] = useState(0);
  const was = useRef(isBusy);
  useEffect(() => {
    if (was.current && !isBusy) setTurns((count) => count + 1);
    was.current = isBusy;
  }, [isBusy]);
  return { turns, isBusy };
}
