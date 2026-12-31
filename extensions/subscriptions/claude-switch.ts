// Which Claude account a chat goes on with when its own is at its limit.
import type { ProviderId } from "@earendil-works/pi-roam/v1/providers";
import type { SubscriptionAccount, UsageWindow } from "./contract.ts";

/** How long an account that refused a request is passed over. */
const REFUSED_MS = 5 * 60_000;
const LIMIT_REFUSAL = /(?<![a-z0-9])429(?![a-z0-9])|rate_limit_error/i;

export type FailedRequest = {
  readonly error: string | undefined;
  /** The account and the model that were asked. */
  readonly provider: string;
  readonly model: string;
  readonly at: number;
  /** Whether the chat still uses that account and model, or nobody chose. */
  isStillChosen(): boolean;
};

export type SwitchReader = {
  /** The accounts of this session, and whether an owner turned the switch on. Readings can be minutes old. */
  accounts(): Promise<{ readonly accounts: readonly SubscriptionAccount[]; readonly autoSwitch: boolean }>;
  /** One account, asked again as soon as its provider allows that: Anthropic once a minute. */
  latest(provider: ProviderId): Promise<SubscriptionAccount | undefined>;
  /** Whether the account has the model. */
  offers(provider: ProviderId, model: string): boolean;
};

/**
 * Answers the account to go on with after a request that failed, the one with the most room first; `undefined` to stay.
 * Only an account counts that Anthropic now says has extra usage off: a request can't be stopped from costing money once
 * it is sent. One for each session, as it remembers which accounts refused.
 */
export function createClaudeSwitch() {
  const refusedUntil = new Map<string, number>();
  return async ({ error, provider: from, model, at, isStillChosen }: FailedRequest, reader: SwitchReader): Promise<ProviderId | undefined> => {
    if (error === undefined || !LIMIT_REFUSAL.test(error) || !isStillChosen()) return undefined;
    refusedUntil.set(from, at + REFUSED_MS);
    const { accounts, autoSwitch } = await reader.accounts();
    if (!autoSwitch || !accounts.some(({ providerId, provider }) => providerId === from && provider === "anthropic")) return undefined;
    const others = accounts
      .filter(({ providerId }) => providerId !== from && (refusedUntil.get(providerId) ?? 0) <= at && reader.offers(providerId, model))
      .filter((account) => canTakeOver(account, model))
      .toSorted((a, b) => (usedFor(model, a) ?? 100) - (usedFor(model, b) ?? 100));
    for (const { providerId } of others) {
      const latest = await reader.latest(providerId);
      if (latest && canTakeOver(latest, model)) return isStillChosen() ? providerId : undefined;
    }
    return undefined;
  };
}

/** Whether Anthropic says that `account` stops at its limit. An answer that could not be read again doesn't count. */
export function neverCostsExtra({ usage, stale }: SubscriptionAccount): boolean {
  return !stale && usage?.extraUsage === false;
}

function canTakeOver(account: SubscriptionAccount, model: string): boolean {
  return account.provider === "anthropic" && neverCostsExtra(account) && (usedFor(model, account) ?? 0) < 100;
}

/** How full the fullest limit that counts for `model` is; `undefined` without one. */
function usedFor(model: string, { usage }: SubscriptionAccount): number | undefined {
  const used = usage?.windows.filter((limit) => countsFor(model, limit)).map((limit) => (limit.limitReached ? 100 : limit.usedPercent)) ?? [];
  return used.length > 0 ? Math.max(...used) : undefined;
}

/** A limit on a model alone has that model's name: "Opus 4.5" counts for `claude-opus-4-5`. */
function countsFor(model: string, { meteredFeature, limitName }: UsageWindow): boolean {
  if (meteredFeature === null) return true;
  const inModel = new Set(wordsOf(model));
  return wordsOf(limitName).every((word) => inModel.has(word));
}

const wordsOf = (name: string) => name.toLowerCase().match(/[a-z0-9]+/g) ?? [];
