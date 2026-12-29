import type { ProviderId } from "@earendil-works/pi-roam/v1/providers";
import type { Fetcher } from "./adapters.ts";
import type { SubscriptionAccount } from "./contract.ts";
import type { ResolvedSubscriptionAccount } from "./service.ts";

const RETRY_MS = 5 * 60_000;

/** Adds the email each sign-in belongs to, to tell a provider's accounts apart. It is asked once for each token. */
export function createAccountEmails(fetcher: Fetcher = fetch, now: () => number = Date.now) {
  const known = new Map<ProviderId, { readonly token: string; readonly email: string | undefined; readonly until: number }>();

  async function emailOf(account: ResolvedSubscriptionAccount): Promise<string | undefined> {
    if (account.provider !== "anthropic" && account.provider !== "openai-codex") return undefined;
    const { providerId, provider, token } = account;
    const last = known.get(providerId);
    if (last?.token === token && now() < last.until) return last.email;
    const email = await (provider === "anthropic" ? claudeEmail(token, fetcher) : codexEmail(token)).catch(() => undefined);
    known.set(providerId, { token, email, until: email === undefined ? now() + RETRY_MS : Number.POSITIVE_INFINITY });
    return email;
  }

  return async (accounts: readonly SubscriptionAccount[], signIns: readonly ResolvedSubscriptionAccount[]): Promise<SubscriptionAccount[]> =>
    Promise.all(
      accounts.map(async (account) => {
        const signIn = signIns.find(({ providerId }) => providerId === account.providerId);
        const email = signIn && (await emailOf(signIn));
        return email === undefined ? account : { ...account, email };
      }),
    );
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
