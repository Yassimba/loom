// The accounts on an owner's page: those signed in to Pi, those of a tool on the server's machine, and whose each is.
import type { Ctx, PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import type { ProviderId } from "@earendil-works/pi-roam/v1/providers";
import type { Fetcher } from "./adapters.ts";
import { CLI_ACCOUNTS } from "./cli-accounts.ts";
import type { SubscriptionAccount } from "./contract.ts";
import type { PluginUsage } from "./plugin-usage.ts";
import { resolveOwnerAccounts } from "./provider-accounts.ts";
import type { ResolvedAccount, SubscriptionService } from "./service.ts";

const EMAIL_RETRY_MS = 5 * 60_000;

interface OwnerAccountsOptions {
  readonly fetcher?: Fetcher | undefined;
  readonly now?: (() => number) | undefined;
}

/** Answers what reads every account of an owner, `caller`. One for all pages: it asks for an email once a sign-in. */
export function createOwnerAccounts(readUsage: SubscriptionService, { fetcher = fetch, now = Date.now }: OwnerAccountsOptions = {}) {
  const emails = new Map<ProviderId, { readonly signIn: string; readonly email: string | undefined; readonly until: number }>();

  async function emailOf(account: ResolvedAccount | undefined): Promise<string | undefined> {
    if (!account || !("readUsage" in account) || !account.readEmail) return undefined;
    const { providerId, signIn } = account;
    const known = emails.get(providerId);
    if (known?.signIn === signIn && now() < known.until) return known.email;
    const email = await account.readEmail(fetcher).catch(() => undefined);
    emails.set(providerId, { signIn, email, until: email === undefined ? now() + EMAIL_RETRY_MS : Number.POSITIVE_INFINITY });
    return email;
  }

  return async (caller: Ctx<PiRoamPrincipal>, plugins: PluginUsage, manual = false): Promise<SubscriptionAccount[]> => {
    const own = await resolveOwnerAccounts(caller, plugins);
    const resolved = [...own, ...CLI_ACCOUNTS.filter(({ provider }) => !own.some((account) => account.provider === provider))];
    const accounts = withoutEmpty(await readUsage(resolved, manual));
    return Promise.all(
      accounts.map(async (account) => {
        const email = await emailOf(resolved.find(({ providerId }) => providerId === account.providerId));
        return email === undefined ? account : { ...account, email };
      }),
    );
  };
}

/** Leaves out tools that are missing or signed out, and a ChatGPT sign-in that only has a link where Codex has the numbers. */
function withoutEmpty(accounts: readonly SubscriptionAccount[]): SubscriptionAccount[] {
  const read = accounts.filter(({ providerId, usage }) => usage !== null || !CLI_ACCOUNTS.some((tool) => tool.providerId === providerId));
  const codex = read.some(({ provider, usage }) => provider === "openai-codex" && usage !== null);
  return read.filter(({ provider, error }) => !(codex && provider === "openai" && error === null));
}
