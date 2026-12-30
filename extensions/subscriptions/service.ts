// Reads the usage of accounts: caches it, shares one read between callers, backs off, and keeps secrets out of errors.
import type { KindName } from "@earendil-works/pi-roam/v1";
import type { ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { redactedAnswer } from "@earendil-works/pi-roam/v1/server/providers";
import { boundedUsageFetcher, type Fetcher, SubscriptionUsageError } from "./adapters.ts";
import type { SubscriptionAccount, SubscriptionProvider, SubscriptionUsage } from "./contract.ts";

const READ_AGAIN_MS = 5 * 60_000;
const COOLDOWN_MS = 15_000;

export interface AccountIdentity {
  readonly providerId: ProviderId;
  readonly thingKind?: KindName | undefined;
  readonly accountName: string;
  readonly provider: SubscriptionProvider;
}

/** An account that says how its usage is read. */
export interface MeteredAccount extends AccountIdentity {
  /** Stands for the sign-in, without telling it. Usage read with another one is not shown. */
  readonly signIn: string;
  /** `null`: nobody can read it after all. */
  readUsage(fetcher: Fetcher): Promise<SubscriptionUsage | null>;
  /**
   * The sign-in now, `undefined` once it is gone. Left out where it can't change. Several callers wait for one read, so this
   * must go on when the one that asked is gone.
   */
  readonly signInNow?: (() => Promise<string | undefined>) | undefined;
  /** What no error may show. */
  readonly secret?: string | undefined;
  readonly readEmail?: ((fetcher: Fetcher) => Promise<string | undefined>) | undefined;
  /** The least time between two reads, where it is not the usual one. */
  readonly cooldownMs?: number | undefined;
}

/** An account whose provider shows its usage on a page alone. */
export interface LinkedAccount extends AccountIdentity {
  readonly usageUrl: string;
  readonly error: string | null;
}

export type ResolvedAccount = MeteredAccount | LinkedAccount;

interface SubscriptionServiceOptions {
  readonly fetcher?: Fetcher | undefined;
  readonly now?: (() => number) | undefined;
}

// Copies only what people and agents may read.
const identityOf = ({ providerId, thingKind, accountName, provider }: AccountIdentity) => ({
  providerId,
  ...(thingKind === undefined ? {} : { thingKind }),
  accountName,
  provider,
});

export type SubscriptionService = ReturnType<typeof createSubscriptionService>;

export function createSubscriptionService(options: SubscriptionServiceOptions = {}) {
  const fetchUsage = boundedUsageFetcher(options.fetcher ?? fetch);
  const now = options.now ?? Date.now;
  const cache = new Map<ProviderId, { readonly signIn: string; readonly next: number; readonly manual: number; readonly account: SubscriptionAccount }>();
  const pending = new Map<ProviderId, Promise<SubscriptionAccount | null>>();

  async function refreshOne(account: MeteredAccount, manual: boolean): Promise<SubscriptionAccount | null> {
    const { providerId, signIn } = account;
    let cached = cache.get(providerId);
    if (cached?.signIn !== signIn) {
      cache.delete(providerId);
      cached = undefined;
    }
    if (cached && now() < (manual ? cached.manual : cached.next)) return { ...cached.account, ...identityOf(account) };

    let read: Pick<SubscriptionAccount, "usage" | "stale" | "error">;
    let retryMs = 0;
    try {
      const usage = await account.readUsage(fetchUsage);
      if (usage === null) {
        cache.delete(providerId);
        return null;
      }
      read = { usage, stale: false, error: null };
    } catch (error) {
      const isTold = error instanceof SubscriptionUsageError;
      if (isTold) retryMs = (error.retryAfterSeconds ?? 0) * 1000;
      const message = isTold ? error.message : "Couldn't check your usage. Try again later.";
      const usage = cached?.account.usage ?? null;
      read = { usage, stale: usage !== null, error: redactedAnswer(message, account.secret ?? "") };
    }
    if (account.signInNow && (await account.signInNow()) !== signIn) return null;

    const shown = { ...identityOf(account), ...read };
    const cooldown = Math.max(account.cooldownMs ?? COOLDOWN_MS, retryMs);
    const at = now();
    const resets = (read.usage?.windows ?? []).map(({ resetsAt }) => Date.parse(resetsAt ?? "") - at).filter((left) => left > 0);
    cache.set(providerId, { signIn, next: at + Math.max(Math.min(READ_AGAIN_MS, ...resets), cooldown), manual: at + cooldown, account: shown });
    return shown;
  }

  async function readOne(account: ResolvedAccount, manual: boolean): Promise<SubscriptionAccount | null> {
    if (!("readUsage" in account)) return { ...identityOf(account), usageUrl: account.usageUrl, usage: null, stale: false, error: account.error };
    const { providerId } = account;
    const inFlight = pending.get(providerId);
    if (inFlight !== undefined) return inFlight;
    const read = refreshOne(account, manual)
      .catch(() => null)
      .finally(() => pending.delete(providerId));
    pending.set(providerId, read);
    return read;
  }

  return async (accounts: readonly ResolvedAccount[], manual = false): Promise<SubscriptionAccount[]> => {
    const read = await Promise.all(accounts.map((account) => readOne(account, manual)));
    return read.filter((account) => account !== null);
  };
}
