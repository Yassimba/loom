// What the server last read of each account, shared by the sidebar, the gauge and the pane.
import { BACKGROUND_CONTEXT, withAbortSignal } from "@earendil-works/pi-roam/v1";
import type { ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { useHeld } from "@earendil-works/pi-roam/v1/web";
import { useCallback, useEffect, useRef, useState } from "react";
import { type SubscriptionAccount, Subscriptions } from "./contract.ts";

const EMPTY_READ = [] as const;
const POLL_INTERVAL_MS = 60_000;
const CLOCK_INTERVAL_MS = 15_000;

export interface SubscriptionPollState {
  readonly accounts: readonly SubscriptionAccount[];
  /** Whether chats go on with another Claude account at a limit. */
  readonly autoSwitch: boolean;
  readonly loading: boolean;
  readonly error: string | undefined;
  readonly now: number;
  readonly refresh: () => void;
  readonly refreshProvider: (providerId: ProviderId) => void;
}

type StoreSnapshot = {
  readonly accounts: readonly SubscriptionAccount[];
  readonly autoSwitch: boolean;
  readonly loading: boolean;
  readonly error: string | undefined;
};

const INITIAL_STORE: StoreSnapshot = { accounts: [], autoSwitch: false, loading: false, error: undefined };
let sharedSnapshot: StoreSnapshot = INITIAL_STORE;
let sharedInflight: AbortController | null = null;
const storeListeners = new Set<() => void>();

function publishStore(next: StoreSnapshot): void {
  sharedSnapshot = next;
  for (const fn of storeListeners) fn();
}

function resetSharedStoreIfIdle(): void {
  if (storeListeners.size > 0) return;
  sharedInflight?.abort();
  sharedInflight = null;
  sharedSnapshot = INITIAL_STORE;
}

function triggerSharedLoad(
  client: {
    list(
      args: { refresh?: boolean; providerId?: ProviderId },
      ctx: ReturnType<typeof withAbortSignal>,
    ): Promise<{ accounts: SubscriptionAccount[]; autoSwitch: boolean }>;
  },
  manual: boolean,
  targetProviderId?: ProviderId,
): void {
  if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
  if (sharedInflight !== null) {
    if (!manual && targetProviderId === undefined) return;
    sharedInflight.abort();
  }
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 15_000);
  sharedInflight = controller;
  publishStore({ ...sharedSnapshot, loading: true });
  void client
    .list(
      {
        ...(manual ? { refresh: true } : {}),
        ...(targetProviderId !== undefined ? { providerId: targetProviderId } : {}),
      },
      withAbortSignal(controller.signal, BACKGROUND_CONTEXT),
    )
    .then(
      (res) => {
        if (controller.signal.aborted) return;
        let nextAccounts = res.accounts;
        if (targetProviderId !== undefined && sharedSnapshot.accounts.length > 0) {
          // A successful empty reply removes a disconnected or newly API-key-backed account.
          const replacement = res.accounts.find((a) => a.providerId === targetProviderId);
          nextAccounts = sharedSnapshot.accounts.filter((a) => a.providerId !== targetProviderId);
          if (replacement) {
            const index = sharedSnapshot.accounts.findIndex((a) => a.providerId === targetProviderId);
            nextAccounts.splice(index < 0 ? nextAccounts.length : index, 0, replacement);
          }
        }
        publishStore({ accounts: nextAccounts, autoSwitch: res.autoSwitch, loading: false, error: undefined });
      },
      (err: unknown) => {
        if (controller.signal.aborted && sharedInflight !== controller) return;
        publishStore({
          autoSwitch: sharedSnapshot.autoSwitch,
          accounts: sharedSnapshot.accounts.map((a) => (a.usage ? { ...a, stale: true } : a)),
          loading: false,
          error: err instanceof Error ? err.message : "Couldn't check your usage. Try again later.",
        });
      },
    )
    .finally(() => {
      clearTimeout(timeoutId);
      if (sharedInflight === controller) {
        sharedInflight = null;
        if (sharedSnapshot.loading) {
          publishStore({ ...sharedSnapshot, loading: false });
        }
      }
    });
}

/** Shows the switch as just saved, without reading every account's usage again. */
export function showAutoSwitch(autoSwitch: boolean): void {
  publishStore({ ...sharedSnapshot, autoSwitch });
}

export function useSubscriptionsData(enabled: boolean): SubscriptionPollState {
  const hold = useHeld(Subscriptions, enabled ? {} : undefined, EMPTY_READ);
  const client = hold.kind === "ready" ? hold.held.plain : undefined;
  const clientRef = useRef(client);
  clientRef.current = client;
  const ready = client !== undefined;

  const [snap, setSnap] = useState<StoreSnapshot>(() => sharedSnapshot);
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    if (!enabled) return;
    const onUpdate = () => {
      setSnap(sharedSnapshot);
      setNow(Date.now());
    };
    storeListeners.add(onUpdate);
    setSnap(sharedSnapshot);
    return () => {
      storeListeners.delete(onUpdate);
      resetSharedStoreIfIdle();
    };
  }, [enabled]);

  useEffect(() => {
    if (!enabled || !ready) return;
    if (sharedSnapshot.accounts.length === 0 && !sharedSnapshot.loading && clientRef.current !== undefined) {
      triggerSharedLoad(clientRef.current, false);
    }
    const pollTimer = setInterval(() => {
      if (clientRef.current !== undefined) triggerSharedLoad(clientRef.current, false);
    }, POLL_INTERVAL_MS);
    const clockTimer = setInterval(() => {
      if (typeof document === "undefined" || document.visibilityState !== "hidden") {
        setNow(Date.now());
      }
    }, CLOCK_INTERVAL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible" && clientRef.current !== undefined) {
        setNow(Date.now());
        triggerSharedLoad(clientRef.current, false);
      }
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      clearInterval(pollTimer);
      clearInterval(clockTimer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [enabled, ready]);

  const unavailableError = hold.kind === "failed" ? hold.error : hold.kind === "unavailable" ? hold.why : snap.error;

  return {
    accounts: snap.accounts,
    autoSwitch: snap.autoSwitch,
    loading: snap.loading || (enabled && hold.kind === "loading" && snap.accounts.length === 0),
    error: unavailableError,
    now,
    refresh: useCallback(() => {
      if (clientRef.current !== undefined) triggerSharedLoad(clientRef.current, true);
    }, []),
    refreshProvider: useCallback((providerId: ProviderId) => {
      if (clientRef.current !== undefined) triggerSharedLoad(clientRef.current, false, providerId);
    }, []),
  };
}
