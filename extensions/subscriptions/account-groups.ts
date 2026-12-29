import type { ProviderId } from "@earendil-works/pi-roam/v1/providers";
import type { SubscriptionAccount, SubscriptionProvider } from "./contract.ts";
import { limitsOf } from "./limits.ts";

export const PROVIDER_NAMES: Record<SubscriptionProvider, string> = {
  "github-copilot": "GitHub Copilot",
  "openai-codex": "OpenAI Codex",
  openai: "OpenAI",
  anthropic: "Anthropic",
  xai: "xAI",
  radius: "Radius",
  "opencode-go": "OpenCode Go",
  openrouter: "OpenRouter",
  deepseek: "DeepSeek",
  moonshotai: "Moonshot AI",
  "moonshotai-cn": "Moonshot AI CN",
};

/** The accounts of each provider together, in the order of their first. */
export function byProvider(accounts: readonly SubscriptionAccount[]): readonly (readonly SubscriptionAccount[])[] {
  return [...Map.groupBy(accounts, ({ provider }) => provider).values()];
}

/** The accounts under names that differ within a provider: a person's own name, else the email, else a number. */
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

/** The account a provider's one mark stands for: the chat's own, else the fullest. */
export function leadOf(group: readonly SubscriptionAccount[], active: ProviderId | undefined): SubscriptionAccount | undefined {
  const used = (account: SubscriptionAccount) => Math.max(-1, ...limitsOf(account).shown.map(({ usedPercent }) => usedPercent));
  return group.find(({ providerId }) => providerId === active) ?? group.toSorted((a, b) => used(b) - used(a))[0];
}
