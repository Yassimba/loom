// The accounts that are signed in to Pi, with how each is read. Only an owner can list workspaces; a session's are those it may use.
import {
  BACKGROUND_CONTEXT,
  type Context,
  type Ctx,
  idOf,
  type KindName,
  NO_KIND,
  PI_WORKSPACE,
  type PiRoamPrincipal,
  type PluginName,
  RolePlaces,
  type SessionId,
  type ThingId,
  ThingsList,
  until,
  type Watchable,
  Workspace,
  type WorkspaceId,
  withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { builtInKindOf, ModelProvider, type ProviderId, SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { OneThing, ThingRecords, Things } from "@earendil-works/pi-roam/v1/server";
import { Secrets, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import { isSubscriptionProvider, type SubscriptionProvider } from "./contract.ts";
import { type PluginUsage, pluginAccount } from "./plugin-usage.ts";
import { signedInAccount } from "./provider-readers.ts";
import type { ResolvedAccount } from "./service.ts";

interface StoredSecretPayload {
  readonly type?: string;
  readonly access?: string;
  readonly refresh?: string;
  readonly expires?: number;
  readonly key?: string;
  readonly accountId?: string;
  readonly enterpriseUrl?: string;
  readonly gatewayUrl?: string;
  readonly gateway?: string;
}

interface DiscoveredProviderThing {
  readonly workspace: WorkspaceId;
  readonly provider: ProviderId;
  readonly kind: KindName;
  readonly name: string;
}

const SECRETS_OWNER = "pi.secrets" as PluginName;
const BUILTIN_KIND_PREFIX = "pi.providers.";
/** Providers whose billing/usage APIs only accept subscription OAuth tokens (not standard pay-per-token API keys). */
const OAUTH_ONLY = new Set<SubscriptionProvider>(["anthropic", "xai"]);
const EXPIRY_BUFFER_MS = 30_000;
const RECHECK_TIMEOUT_MS = 15_000;
const CHATGPT_USAGE_URL = "https://chatgpt.com/settings/usage";

/** Reads a remote `Watchable`'s current value by opening a single watch and stopping it immediately. */
async function valueOnce<T>(member: Watchable<T>, ctx: Context): Promise<T> {
  const watched = await member.watch(ctx);
  try {
    return watched.value;
  } finally {
    await watched.stop();
  }
}

/** Resolves real UUIDv7 `WorkspaceId`s (never `""` / `PI_WORKSPACE`, which `ThingKind.contract` does not accept). */
async function listLiveWorkspaces(callCtx: Ctx<PiRoamPrincipal>): Promise<readonly WorkspaceId[]> {
  const ids = new Set<WorkspaceId>();
  try {
    const rootWs = await callCtx.get(Workspace, { workspace: PI_WORKSPACE });
    const rootInfo = await valueOnce(rootWs.info, callCtx);
    if (rootInfo.workspace) ids.add(rootInfo.workspace);
  } catch {
    // Continue to RolePlaces fallback.
  }
  try {
    const places = await callCtx.get(RolePlaces, {
      under: PI_WORKSPACE,
      kind: "",
      containers: true,
      makes: "",
      activity: false,
    });
    const listed = await valueOnce(places.list, callCtx);
    for (const row of listed.rows) {
      if (row.workspace) ids.add(row.workspace);
    }
  } catch {
    // Keep already discovered root workspace.
  }
  return [...ids];
}

async function discoverProviderThings(callCtx: Ctx<PiRoamPrincipal>): Promise<readonly DiscoveredProviderThing[]> {
  const workspaces = await listLiveWorkspaces(callCtx);
  const seen = new Set<ProviderId>();
  const found: DiscoveredProviderThing[] = [];

  for (const workspace of workspaces) {
    const things = await callCtx.get(ThingsList, { workspace, kind: NO_KIND, from: "here" }).catch(() => null);
    if (things === null) continue;
    const listed = await valueOnce(things.list, callCtx).catch(() => null);
    if (listed === null) continue;

    for (const row of listed.rows) {
      const provider = idOf(ModelProvider, row);
      if (provider === undefined || seen.has(provider)) continue;
      seen.add(provider);
      found.push({
        workspace,
        provider,
        kind: row.kind,
        name: row.name,
      });
    }
  }

  return found;
}

export type ServerContext = Ctx<PiRoamPrincipal>;

async function readSecretPayload(
  ctx: ServerContext,
  thing: ThingId,
  provider: SubscriptionProvider,
  allowed: () => boolean,
): Promise<StoredSecretPayload | null> {
  const records = await ctx.get(ThingRecords, {});
  const page = await records.records.ofThing.page({ owner: SECRETS_OWNER, thing }, 8, ctx);
  // Tokens are opaque, not chronological. Don't guess which Codex account to bill during a sign-in change.
  if (provider === "openai-codex" && page.items.length !== 1) return null;
  const secrets = await ctx.get(Secrets, {});
  for (const item of page.items.toReversed()) {
    if (!allowed()) return null;
    const payload = await withSecret(
      secrets,
      { thing, token: item.token },
      (bytes) => JSON.parse(new TextDecoder().decode(bytes)) as StoredSecretPayload,
      ctx,
    ).catch(() => null);
    if (payload && typeof payload === "object") return payload;
  }
  return null;
}

function inferProviderTypeFromKind(kind: KindName): string {
  if (kind.startsWith(BUILTIN_KIND_PREFIX)) {
    return kind.slice(BUILTIN_KIND_PREFIX.length);
  }
  if (kind === ("pi.radius.models" as KindName)) {
    return "radius";
  }
  return "";
}

function freshAccess(payload: StoredSecretPayload | null): payload is StoredSecretPayload & { access: string } {
  return (
    payload?.type === "oauth" &&
    typeof payload.access === "string" &&
    !!payload.access &&
    typeof payload.expires === "number" &&
    payload.expires > Date.now() + EXPIRY_BUFFER_MS
  );
}

async function resolveAccount(
  ctx: ServerContext,
  entry: DiscoveredProviderThing,
  allowed: () => boolean,
  plugins: PluginUsage,
): Promise<ResolvedAccount | null> {
  const provider = inferProviderTypeFromKind(entry.kind);
  if (!allowed()) return null;
  const identity = { providerId: entry.provider, thingKind: entry.kind, accountName: entry.name.trim() };
  if (!isSubscriptionProvider(provider)) return pluginAccount(identity, plugins);
  const kind = builtInKindOf(provider);
  const globalRadius = entry.kind === ("pi.radius.models" as KindName);
  const ref = kind && !globalRadius ? await ctx.get(kind.contract, { workspace: entry.workspace, thing: entry.provider }) : undefined;
  if (!globalRadius && !ref) return null;

  const info = ref && (await valueOnce(ref.info, ctx));
  if (info && info.providerType !== provider) return null;
  if (!identity.accountName && info) identity.accountName = info.providerName;
  if (provider === "openai" || provider === "openai-codex") {
    // info.method describes the stored login even when a file or app key takes precedence.
    if (!ref || info?.method !== "oauth" || (await valueOnce(ref.source, ctx)).kind !== "stored" || !allowed()) return null;
    // Direct ChatGPT sign-in is status-only, even for an explicit refresh.
    if (provider === "openai") {
      const error = info.status === "signInAgain" ? "Your OpenAI sign-in no longer works. Sign in again under Global." : null;
      return { ...identity, provider, usageUrl: CHATGPT_USAGE_URL, error };
    }
    if (info.status !== "signedIn") return null;
    let payload = await readSecretPayload(ctx, entry.provider, provider, allowed);
    if (payload?.type !== "oauth" || !allowed()) return null;
    if (!freshAccess(payload)) {
      const stillOAuth = async () => {
        const now = await valueOnce(ref.info, ctx);
        return (
          now.providerType === provider &&
          now.method === "oauth" &&
          now.status === "signedIn" &&
          (await valueOnce(ref.source, ctx)).kind === "stored" &&
          allowed()
        );
      };
      if (!ref.authorize || !(await stillOAuth())) return null;
      // Trigger Pi's refresh but never pair request auth with an old account id or use a configured key.
      await ref.authorize({}, ctx);
      if (!(await stillOAuth())) return null;
      payload = await readSecretPayload(ctx, entry.provider, provider, allowed);
      if (!freshAccess(payload) || !allowed()) return null;
    }
    const accountId = typeof payload.accountId === "string" ? payload.accountId : undefined;
    return signedInAccount({ ...identity, provider }, { token: payload.access, accountId });
  }

  // Other adapters retain their own credential selection. Radius's movable models use Pi's singleton account.
  const thing = globalRadius ? (await ctx.get(OneThing, { kind: "pi.radius.account" as KindName })).thing.value : entry.provider;
  if (!thing || !allowed()) return null;
  const payload = await readSecretPayload(ctx, thing, provider, allowed).catch(() => null);
  if (!allowed()) return null;
  const method = info?.method ?? payload?.type;
  if (OAUTH_ONLY.has(provider) && method !== "oauth") return null;
  const authorize = async () => {
    if (!ref?.authorize || !allowed()) return undefined;
    return (await ref.authorize({}, ctx).catch(() => null))?.auth.apiKey;
  };
  if (provider === "github-copilot") {
    const token = method === "oauth" ? payload?.refresh : payload?.key || (await authorize());
    if (!token || typeof token !== "string") return null;
    const enterpriseUrl = typeof payload?.enterpriseUrl === "string" ? payload.enterpriseUrl : undefined;
    return signedInAccount({ ...identity, provider }, { token, enterpriseUrl });
  }
  let token = freshAccess(payload) ? payload.access : await authorize();
  if (!token && payload?.type === "api_key") token = payload.key;
  if (!token && payload?.type === "oauth" && payload.expires === undefined) token = payload.access;
  if (!token || typeof token !== "string") return null;
  const gatewayUrl = [payload?.gatewayUrl, payload?.gateway].find((url) => typeof url === "string");
  return signedInAccount({ ...identity, provider }, { token, gatewayUrl });
}

/** Lets a reader ask for the sign-in again. In a context of its own: others can wait for the same read. */
function withSignInNow(account: ResolvedAccount, entry: DiscoveredProviderThing, plugins: PluginUsage): ResolvedAccount {
  if (!("readUsage" in account) || account.provider === "other") return account;
  const signInNow = async () => {
    const context = withAbortSignal(AbortSignal.timeout(RECHECK_TIMEOUT_MS), BACKGROUND_CONTEXT);
    const now = await plugins.host.root((server) => resolveAccount(server, entry, () => true, plugins), context).catch(() => null);
    return now && "readUsage" in now ? now.signIn : undefined;
  };
  return { ...account, signInNow };
}

/** Every account signed in to Pi, for its owner `caller`. */
export async function resolveOwnerAccounts(caller: Ctx<PiRoamPrincipal>, plugins: PluginUsage): Promise<ResolvedAccount[]> {
  return plugins.host.root(async (server) => {
    const accounts: ResolvedAccount[] = [];
    for (const entry of await discoverProviderThings(caller)) {
      const account = await resolveAccount(server, entry, () => true, plugins).catch(() => null);
      if (account) accounts.push(withSignInNow(account, entry, plugins));
    }
    return accounts;
  }, caller);
}

export async function sessionModels(server: ServerContext, session: SessionId) {
  const models = await server.get(SessionModels, { workspace: session, agents: "own" });
  await until(models.complete, Boolean, withAbortSignal(AbortSignal.timeout(3000), server));
  return models;
}

/** The accounts that the agents of `session` may use now; with `only`, that one alone. */
export async function resolveSessionAccounts(session: SessionId, plugins: PluginUsage, context: Context, only?: ProviderId): Promise<ResolvedAccount[]> {
  const resolve = async (server: ServerContext) => {
    const models = await sessionModels(server, session);
    const listed = await valueOnce(models.listed, server);
    const accounts: ResolvedAccount[] = [];
    for (const { provider, name } of listed.rows) {
      if (only !== undefined && provider !== only) continue;
      const allowed = () => models.providers.value.includes(provider);
      if (!allowed()) continue;
      const kind = await (await server.get(Things, {})).kindOf({ thing: provider }, server);
      if (!kind) continue;
      const entry = { provider, name, kind, workspace: session };
      const account = await resolveAccount(server, entry, allowed, plugins).catch(() => null);
      if (account && allowed()) accounts.push(withSignInNow(account, entry, plugins));
    }
    return accounts.filter(({ providerId }) => models.providers.value.includes(providerId));
  };
  return plugins.host.root(resolve, context).catch(() => []);
}
