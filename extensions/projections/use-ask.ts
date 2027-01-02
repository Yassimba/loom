// Asks the session's worker something, and again when `key` changes.
import { type Context, type SessionId, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { useAction, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useEffectEvent, useState } from "react";
import { messages } from "./messages.ts";
import { Helper } from "./own.ts";

const NO_FIELDS = [] as const;

export function useHelper(session: SessionId) {
  const held = useHeld(Helper, { session }, NO_FIELDS);
  return { held, helper: held.kind === "ready" ? held.held.can.send : undefined };
}
export type HelperMethods = NonNullable<ReturnType<typeof useHelper>["helper"]>;

export type Answer<T> = { readonly value?: T; readonly error?: string };

/** Empty while it is asking. */
export function useAsk<T>(session: SessionId, key: string | undefined, ask: (helper: HelperMethods, ctx: Context) => Promise<T>): Answer<T> {
  const { t } = useMessages(messages);
  const action = useAction();
  const { held, helper } = useHelper(session);
  const [answer, setAnswer] = useState<Answer<T> & { readonly key?: string | undefined }>({});
  const start = useEffectEvent(async (signal: AbortSignal) => {
    if (!helper) return;
    const result = await action.overlap((ctx) => ask(helper, withAbortSignal(signal, ctx)));
    if (!signal.aborted) setAnswer(result.kind === "done" ? { key, value: result.value } : { key, error: result.error });
  });
  const isReady = helper !== undefined;
  useEffect(() => {
    if (!isReady || key === undefined) return;
    const left = new AbortController();
    void start(left.signal);
    return () => left.abort();
  }, [key, isReady]);
  if (held.kind === "failed") return { error: held.error };
  if (held.kind === "unavailable") return { error: held.why ?? t("unavailable") };
  if (held.kind === "ready" && !helper) return { error: t("unavailable") };
  return answer.key === key ? answer : {};
}

/** What was there the last time, at once, and then what there is now. */
export function useNewest<T extends { readonly kind: string; readonly isOld?: boolean | undefined }>(
  session: SessionId,
  key: string,
  ask: (helper: HelperMethods, ctx: Context, old: boolean) => Promise<T>,
): Answer<T> & { readonly isUpdating: boolean } {
  const last = useAsk(session, key, (helper, ctx) => ask(helper, ctx, true));
  const isOld = last.value?.isOld === true;
  const now = useAsk(session, isOld ? `${key} now` : undefined, (helper, ctx) => ask(helper, ctx, false));
  if (!isOld) return { ...last, isUpdating: false };
  if (now.error !== undefined) return { error: now.error, isUpdating: false };
  return { value: now.value ?? (last.value as T), isUpdating: now.value === undefined };
}
