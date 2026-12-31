// How Loom reads each provider that it knows. A new one needs an entry here, its fetch in `adapters.ts` and its name in `contract.ts`.
import { createHash } from "node:crypto";
import {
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
import type { SubscriptionProvider, SubscriptionUsage } from "./contract.ts";
import type { AccountIdentity, MeteredAccount } from "./service.ts";

export type MeteredProvider = Exclude<SubscriptionProvider, "openai" | "other">;

/** What a sign-in or key holds. Only `token` is there for every provider. */
export type Credential = {
  readonly token: string;
  readonly accountId?: string | undefined;
  readonly enterpriseUrl?: string | undefined;
  readonly gatewayUrl?: string | undefined;
};

type Reader = {
  usage(credential: Credential, fetcher: Fetcher): Promise<SubscriptionUsage>;
  email?(token: string, fetcher: Fetcher): Promise<string | undefined>;
  readonly cooldownMs?: number;
};

const READERS: Readonly<Record<MeteredProvider, Reader>> = {
  anthropic: { usage: ({ token }, fetcher) => fetchAnthropicSubscriptionUsage(token, fetcher), email: claudeEmail, cooldownMs: 60_000 },
  "openai-codex": { usage: ({ token, accountId }, fetcher) => fetchCodexSubscriptionUsage(token, fetcher, accountId), email: codexEmail },
  "github-copilot": { usage: ({ token, enterpriseUrl }, fetcher) => fetchGitHubCopilotSubscriptionUsage(token, fetcher, enterpriseUrl) },
  "opencode-go": { usage: ({ token }, fetcher) => fetchOpenCodeGoSubscriptionUsage(token, fetcher) },
  radius: { usage: ({ token, gatewayUrl }, fetcher) => fetchRadiusUsage(token, fetcher, gatewayUrl) },
  xai: { usage: ({ token }, fetcher) => fetchXaiSubscriptionUsage(token, fetcher) },
  openrouter: { usage: ({ token }, fetcher) => fetchOpenRouterUsage(token, fetcher) },
  deepseek: { usage: ({ token }, fetcher) => fetchDeepSeekUsage(token, fetcher) },
  moonshotai: { usage: ({ token }, fetcher) => fetchMoonshotUsage(token, fetcher, "global") },
  "moonshotai-cn": { usage: ({ token }, fetcher) => fetchMoonshotUsage(token, fetcher, "cn") },
};

/** An account that Loom reads with `credential`. */
export function signedInAccount(identity: AccountIdentity & { readonly provider: MeteredProvider }, credential: Credential): MeteredAccount {
  const { usage, email, cooldownMs } = READERS[identity.provider];
  const { token, accountId = "", enterpriseUrl = "", gatewayUrl = "" } = credential;
  return {
    ...identity,
    signIn: createHash("sha256")
      .update(JSON.stringify([identity.provider, token, accountId, enterpriseUrl, gatewayUrl]))
      .digest("hex"),
    secret: token,
    readUsage: (fetcher) => usage(credential, fetcher),
    readEmail: email && ((fetcher) => email(token, fetcher)),
    cooldownMs,
  };
}

async function claudeEmail(token: string, fetcher: Fetcher): Promise<string | undefined> {
  const response = await fetcher("https://api.anthropic.com/api/oauth/profile", {
    headers: { Authorization: `Bearer ${token}`, "anthropic-beta": "oauth-2025-04-20" },
    signal: AbortSignal.timeout(5000),
    redirect: "error",
  });
  return response.ok ? textAt(await response.json(), "account", "email") : undefined;
}

/** OpenAI writes it in the token itself. */
async function codexEmail(token: string): Promise<string | undefined> {
  return textAt(JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8")), "https://api.openai.com/profile", "email");
}

function textAt(from: unknown, ...path: readonly string[]): string | undefined {
  const found = path.reduce<unknown>((at, key) => (typeof at === "object" && at !== null ? (at as Record<string, unknown>)[key] : undefined), from);
  return typeof found === "string" && found !== "" ? found : undefined;
}
