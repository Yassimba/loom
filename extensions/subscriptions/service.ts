// Per-account subscription caching, in-flight deduplication, Retry-After backoff, and secret redaction.

import { createHash } from "node:crypto";
import { checkValue, type KindName } from "@earendil-works/pi-roam/v1";
import type { ModelProviderInfo, ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { redactedAnswer } from "@earendil-works/pi-roam/v1/server/providers";
import {
  boundedUsageFetcher,
  type Fetcher,
  fetchAnthropicSubscriptionUsage,
  fetchCodexSubscriptionUsage,
  fetchDeepSeekUsage,
  fetchGitHubCopilotSubscriptionUsage,
  fetchMoonshotUsage,
  fetchOpenCodeGoSubscriptionUsage,
  fetchOpenRouterUsage,
  fetchRadiusUsage,
  fetchXaiSubscriptionUsage,
} from "./adapters.ts";
import type { UsageFailure } from "./contract.server.ts";
import { type SubscriptionAccount, type SubscriptionProvider, type SubscriptionUsage, SubscriptionUsageSchema } from "./contract.ts";
import { SubscriptionUsageError } from "./window-math.ts";

interface AccountIdentity {
  readonly providerId: ProviderId;
  readonly thingKind?: KindName | undefined;
  readonly accountName: string;
}

interface ResolvedSubscriptionCredential extends AccountIdentity {
  readonly provider: Exclude<SubscriptionProvider, "openai" | "other">;
  readonly token: string;
  readonly accountId?: string | undefined;
  readonly enterpriseUrl?: string | undefined;
  readonly gatewayUrl?: string | undefined;
  /** Reads the usage without a token of ours. */
  readonly readUsage?: (() => Promise<SubscriptionUsage>) | undefined;
}

/** An account that another plugin reads, with a key of its own. */
interface SourcedAccount extends AccountIdentity {
  readonly provider: "other";
  readonly token: "";
  /** `null`: no source knows the provider. */
  readonly readSource: () => Promise<SubscriptionUsage | UsageFailure | null>;
}

type ReadableAccount = ResolvedSubscriptionCredential | SourcedAccount;

export type ResolvedSubscriptionAccount = ReadableAccount | (AccountIdentity & { readonly provider: "openai"; readonly status: ModelProviderInfo["status"] });

interface SubscriptionServiceOptions {
  readonly fetcher?: Fetcher | undefined;
  readonly now?: (() => number) | undefined;
}

// Copy only public account fields. A resolved credential can also contain a bearer token.
function accountIdentity(cred: ResolvedSubscriptionAccount) {
  return {
    providerId: cred.providerId,
    ...(cred.thingKind !== undefined ? { thingKind: cred.thingKind } : {}),
    accountName: cred.accountName,
    provider: cred.provider,
  };
}

function credentialDigest(cred: ReadableAccount): string {
  if (cred.provider === "other") return `other:${cred.thingKind}`;
  return createHash("sha256")
    .update(JSON.stringify([cred.provider, cred.token, cred.accountId ?? "", cred.enterpriseUrl ?? "", cred.gatewayUrl ?? ""]))
    .digest("hex");
}

/** Checks what another plugin answers: one bad value would keep every account from the page. */
async function querySource({ readSource }: SourcedAccount): Promise<SubscriptionUsage | null> {
  const answer = await readSource();
  if (answer === null) return null;
  if ("error" in answer) throw new SubscriptionUsageError(answer.error, answer.retryAfterSeconds);
  if (checkValue(SubscriptionUsageSchema, answer) !== undefined) {
    throw new SubscriptionUsageError("The plugin that reads this usage sent data that Loom can't read.");
  }
  return answer;
}

async function queryProvider(cred: ReadableAccount, fetchUsage: Fetcher): Promise<SubscriptionUsage | null> {
  if (cred.provider === "other") return querySource(cred);
  if (cred.readUsage) return cred.readUsage();
  switch (cred.provider) {
    case "anthropic":
      return fetchAnthropicSubscriptionUsage(cred.token, fetchUsage);
    case "openai-codex":
      return fetchCodexSubscriptionUsage(cred.token, fetchUsage, cred.accountId);
    case "github-copilot":
      return fetchGitHubCopilotSubscriptionUsage(cred.token, fetchUsage, cred.enterpriseUrl);
    case "opencode-go":
      return fetchOpenCodeGoSubscriptionUsage(cred.token, fetchUsage);
    case "radius":
      return fetchRadiusUsage(cred.token, fetchUsage, cred.gatewayUrl);
    case "xai":
      return fetchXaiSubscriptionUsage(cred.token, fetchUsage);
    case "openrouter":
      return fetchOpenRouterUsage(cred.token, fetchUsage);
    case "deepseek":
      return fetchDeepSeekUsage(cred.token, fetchUsage);
    case "moonshotai":
      return fetchMoonshotUsage(cred.token, fetchUsage, "global");
    case "moonshotai-cn":
      return fetchMoonshotUsage(cred.token, fetchUsage, "cn");
  }
}

export function createSubscriptionService(options: SubscriptionServiceOptions = {}) {
  const fetchUsage = boundedUsageFetcher(options.fetcher ?? fetch);
  const now = options.now ?? Date.now;

  const cache = new Map<
    ProviderId,
    {
      readonly key: string;
      readonly next: number;
      readonly manual: number;
      readonly account: SubscriptionAccount;
    }
  >();
  const pending = new Map<ProviderId, Promise<SubscriptionAccount | null>>();

  async function refreshOne(cred: ReadableAccount, manual: boolean, recheckKey: () => Promise<string | null>): Promise<SubscriptionAccount | null> {
    const key = credentialDigest(cred);
    let cached = cache.get(cred.providerId);
    if (cached?.key !== key) {
      cache.delete(cred.providerId);
      cached = undefined;
    }
    if (cached && now() < (manual ? cached.manual : cached.next)) {
      const sameMeta = cached.account.accountName === cred.accountName && cached.account.thingKind === cred.thingKind;
      return sameMeta
        ? cached.account
        : {
            ...cached.account,
            accountName: cred.accountName,
            ...(cred.thingKind !== undefined ? { thingKind: cred.thingKind } : {}),
          };
    }

    let account: SubscriptionAccount;
    let retryMs = 0;
    try {
      const usage = await queryProvider(cred, fetchUsage);
      if (usage === null) {
        cache.delete(cred.providerId);
        return null;
      }
      account = {
        ...accountIdentity(cred),
        usage,
        stale: false,
        error: null,
      };
    } catch (err) {
      if (err instanceof SubscriptionUsageError) {
        retryMs = (err.retryAfterSeconds ?? 0) * 1000;
      }
      const rawMessage = err instanceof SubscriptionUsageError ? err.message : "Couldn't check your usage. Try again later.";
      account = {
        ...accountIdentity(cred),
        usage: cached?.account.usage ?? null,
        stale: cached?.account.usage != null,
        error: redactedAnswer(rawMessage, cred.token),
      };
    }

    if ((await recheckKey()) !== key) return null;

    const cooldown = Math.max(cred.provider === "anthropic" ? 60_000 : 15_000, retryMs);
    const at = now();
    const upcoming =
      account.usage?.windows.flatMap((w) => {
        const reset = Date.parse(w.resetsAt ?? "");
        return reset > at ? [reset - at] : [];
      }) ?? [];
    const autoTtl = upcoming.length > 0 ? Math.min(300_000, ...upcoming) : 300_000;
    cache.set(cred.providerId, {
      key,
      next: at + Math.max(autoTtl, cooldown),
      manual: at + cooldown,
      account,
    });
    return account;
  }

  async function readOne(cred: ResolvedSubscriptionAccount, manual: boolean, recheckKey: () => Promise<string | null>): Promise<SubscriptionAccount | null> {
    if (cred.provider === "openai") {
      return {
        ...accountIdentity(cred),
        usage: null,
        stale: false,
        error: cred.status === "signInAgain" ? "Your OpenAI sign-in no longer works. Sign in again under Global." : null,
      };
    }
    const inFlight = pending.get(cred.providerId);
    if (inFlight !== undefined) return inFlight;
    const req = refreshOne(cred, manual, recheckKey)
      .catch(() => null)
      .finally(() => pending.delete(cred.providerId));
    pending.set(cred.providerId, req);
    return req;
  }

  return async (listAccounts: () => Promise<readonly ResolvedSubscriptionAccount[]>, manual = false): Promise<SubscriptionAccount[]> => {
    const settled = await Promise.all(
      (await listAccounts()).map((cred) =>
        readOne(cred, manual, async () => {
          const latest = (await listAccounts()).find((c) => c.providerId === cred.providerId);
          return latest && latest.provider !== "openai" ? credentialDigest(latest) : null;
        }),
      ),
    );
    return settled.filter((item): item is SubscriptionAccount => item !== null);
  };
}
