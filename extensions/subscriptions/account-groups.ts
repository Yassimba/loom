import type { ProviderId } from "@earendil-works/pi-roam/v1/providers";
import type { SubscriptionAccount } from "./contract.ts";
import { fullest, limitsOf } from "./limits.ts";

export const groupKey = ({ provider, providerId }: SubscriptionAccount): string => (provider === "other" ? providerId : provider);

export function byProvider(accounts: readonly SubscriptionAccount[]): readonly (readonly SubscriptionAccount[])[] {
  return [...Map.groupBy(accounts, groupKey).values()];
}

export function withDistinctNames(accounts: readonly SubscriptionAccount[]): readonly SubscriptionAccount[] {
  const repeated = (name: string, names: readonly string[]) => names.filter((each) => each === name).length > 1;
  const names = new Map<ProviderId, string>();
  for (const group of byProvider(accounts)) {
    const given = group.map(({ accountName }) => accountName);
    const better = group.map(({ accountName, email }) => (repeated(accountName, given) ? (email ?? accountName) : accountName));
    group.forEach(({ providerId }, at) => {
      const name = better[at] ?? "";
      names.set(providerId, repeated(name, better) ? `${name} (${at + 1})` : name);
    });
  }
  return accounts.map((account) => ({ ...account, accountName: names.get(account.providerId) ?? account.accountName }));
}

export function leadOf(group: readonly SubscriptionAccount[], active: ProviderId | undefined): SubscriptionAccount | undefined {
  const used = (account: SubscriptionAccount) => fullest(limitsOf(account).shown)?.usedPercent ?? -1;
  return group.find(({ providerId }) => providerId === active) ?? group.toSorted((a, b) => used(b) - used(a))[0];
}
