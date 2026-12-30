import type { ProviderId } from "@earendil-works/pi-roam/v1/providers";
import type { SubscriptionAccount, UsageWindow } from "./contract.ts";
import { EXTRA_USAGE_OFF } from "./window-math.ts";

const LIMIT_REFUSAL = /(?<![a-z0-9])429(?![a-z0-9])|rate_limit_error/i;

export function isLimitRefusal(error: string | undefined): boolean {
  return error !== undefined && LIMIT_REFUSAL.test(error);
}

export function accountsAtNoExtraCost(
  accounts: readonly SubscriptionAccount[],
  { from, model, refused }: { readonly from: string; readonly model: string; readonly refused: ReadonlySet<string> },
): readonly ProviderId[] {
  if (!accounts.some(({ providerId, provider }) => providerId === from && provider === "anthropic")) return [];
  return accounts
    .filter((account) => account.provider === "anthropic" && account.providerId !== from && neverCostsExtra(account) && !refused.has(account.providerId))
    .map((account) => ({ providerId: account.providerId, used: usedFor(model, account) }))
    .filter(({ used }) => used === undefined || used < 100)
    .toSorted((a, b) => (a.used ?? 100) - (b.used ?? 100))
    .map(({ providerId }) => providerId);
}

export function neverCostsExtra({ usage, stale }: SubscriptionAccount): boolean {
  return !stale && usage?.details?.some(({ label, value }) => label === EXTRA_USAGE_OFF.label && value === EXTRA_USAGE_OFF.value) === true;
}

function usedFor(model: string, { usage }: SubscriptionAccount): number | undefined {
  if (!usage) return undefined;
  const named = model.toLowerCase();
  const counts = ({ meteredFeature, limitName }: UsageWindow) => meteredFeature === null || named.includes(limitName.toLowerCase());
  const used = usage.windows.filter(counts).map((limit) => (limit.limitReached ? 100 : limit.usedPercent));
  return used.length > 0 ? Math.max(...used) : undefined;
}
