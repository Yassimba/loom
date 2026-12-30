// Only the owner can enumerate workspaces. Workers resolve providers from their authenticated session's Use grants.

import {
  allow,
  BACKGROUND_CONTEXT,
  type Context,
  type Ctx,
  constant,
  defineFacet,
  deny,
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
import { admitOwner, OneThing, ServerRuntime, ThingRecords, Things } from "@earendil-works/pi-roam/v1/server";
import { Preferences } from "@earendil-works/pi-roam/v1/server/preferences";
import { Secrets, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import { createAccountEmails } from "./account-emails.ts";
import { AutoSwitch, serveAutoSwitch } from "./auto-switch.ts";
import { addCliAccounts, withoutEmptyAccounts } from "./cli-accounts.ts";
import { type UsageSource, UsageSources } from "./contract.server.ts";
import {
  isSubscriptionProvider,
  RailPanelPreference,
  type SubscriptionAccount,
  type SubscriptionProvider,
  Subscriptions,
  SubscriptionsWorkerReader,
} from "./contract.ts";
import { createSubscriptionService, type ResolvedSubscriptionAccount } from "./service.ts";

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
const SOURCE_TIMEOUT_MS = 15_000;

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

type ServerContext = Ctx<PiRoamPrincipal>;
type AsServer = <T>(work: (server: ServerContext) => Promise<T>, ctx: Context) => Promise<T>;

/** The account of a provider that Loom has no reader for; `null` where no other plugin reads its kind either. */
type SourcedAccounts = (entry: DiscoveredProviderThing) => ResolvedSubscriptionAccount | null;

/** Accounts read by `sources`, the first that knows a provider. */
export const accountsFrom =
  (sources: readonly UsageSource[], asServer: AsServer): SourcedAccounts =>
  (entry) => {
    const ofKind = sources.filter(({ kind }) => kind === entry.kind);
    if (ofKind.length === 0) return null;
    return {
      providerId: entry.provider,
      thingKind: entry.kind,
      accountName: entry.name.trim(),
      provider: "other",
      token: "",
      // Not in the caller's context: others wait for the same answer, also once the page that asked is closed.
      readSource: async () => {
        let failure: { readonly error: unknown } | undefined;
        for (const source of ofKind) {
          try {
            const answer = await asServer(
              (server) => source.read(entry.provider, server),
              withAbortSignal(AbortSignal.timeout(SOURCE_TIMEOUT_MS), BACKGROUND_CONTEXT),
            );
            if (answer !== null) return answer;
          } catch (error) {
            // Another source may still know the provider.
            failure ??= { error };
          }
        }
        if (failure) throw failure.error;
        return null;
      },
    };
  };

const NO_SOURCES: SourcedAccounts = () => null;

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
  sourced: SourcedAccounts,
): Promise<ResolvedSubscriptionAccount | null> {
  const provider = inferProviderTypeFromKind(entry.kind);
  if (!allowed()) return null;
  if (!isSubscriptionProvider(provider)) return sourced(entry);
  const identity = { providerId: entry.provider, thingKind: entry.kind, accountName: entry.name.trim() };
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
    if (provider === "openai") return { ...identity, provider, status: info.status };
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
    return {
      ...identity,
      provider,
      token: payload.access,
      accountId: typeof payload.accountId === "string" ? payload.accountId : undefined,
    };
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
    return {
      ...identity,
      provider,
      token,
      enterpriseUrl: typeof payload?.enterpriseUrl === "string" ? payload.enterpriseUrl : undefined,
    };
  }
  let token = freshAccess(payload) ? payload.access : await authorize();
  if (!token && payload?.type === "api_key") token = payload.key;
  if (!token && payload?.type === "oauth" && payload.expires === undefined) token = payload.access;
  if (!token || typeof token !== "string") return null;
  return {
    ...identity,
    provider,
    token,
    gatewayUrl: typeof payload?.gatewayUrl === "string" ? payload.gatewayUrl : typeof payload?.gateway === "string" ? payload.gateway : undefined,
  };
}

export async function resolveOwnerAccounts(
  caller: Ctx<PiRoamPrincipal>,
  server: ServerContext,
  filter?: ProviderId,
  sourced: SourcedAccounts = NO_SOURCES,
): Promise<ResolvedSubscriptionAccount[]> {
  const accounts: ResolvedSubscriptionAccount[] = [];
  for (const entry of await discoverProviderThings(caller)) {
    if (filter !== undefined && entry.provider !== filter) continue;
    const account = await resolveAccount(server, entry, () => true, sourced).catch(() => null);
    if (account) accounts.push(account);
  }
  return accounts;
}

async function sessionModels(server: ServerContext, session: SessionId) {
  const models = await server.get(SessionModels, { workspace: session, agents: "own" });
  await until(models.complete, Boolean, withAbortSignal(AbortSignal.timeout(3000), server));
  return models;
}

export async function resolveSessionAccounts(
  server: ServerContext,
  session: SessionId,
  filter?: ProviderId,
  sourced: SourcedAccounts = NO_SOURCES,
): Promise<ResolvedSubscriptionAccount[]> {
  try {
    const models = await sessionModels(server, session);
    const listed = await valueOnce(models.listed, server);
    const accounts: ResolvedSubscriptionAccount[] = [];
    for (const { provider, name } of listed.rows) {
      if (filter !== undefined && provider !== filter) continue;
      const allowed = () => models.providers.value.includes(provider);
      if (!allowed()) continue;
      const kind = await (await server.get(Things, {})).kindOf({ thing: provider }, server);
      if (!kind) continue;
      const account = await resolveAccount(server, { provider, name, kind, workspace: session }, allowed, sourced).catch(() => null);
      if (account && allowed()) accounts.push(account);
    }
    return accounts.filter(({ providerId }) => models.providers.value.includes(providerId));
  } catch {
    return [];
  }
}

export default defineFacet((host, self) => {
  self.contribute(Preferences, [RailPanelPreference]);
  host.serve(UsageSources, { compose: (table) => table.flatMap(({ value }) => value) });
  serveAutoSwitch(host);
  const autoSwitch = async (server: ServerContext) => (await server.get(AutoSwitch, {})).on({}, server);
  // One for every page and chat: a provider also limits how often its usage is read.
  const service = createSubscriptionService();
  const withEmails = createAccountEmails();

  host.serve(
    Subscriptions,
    (_params, _principal, _admitted, objSelf) => {
      const runtime = objSelf.registry(ServerRuntime);
      const sources = objSelf.registry(UsageSources);
      const accounts = objSelf.writable<SubscriptionAccount[]>([]);
      const switches = objSelf.writable(false);
      return {
        accounts: objSelf.derive([accounts], ([now]) => now),
        autoSwitch: objSelf.derive([switches], ([now]) => now),
        async refresh({ manual }, callCtx) {
          const { host } = runtime.value;
          const sourced = accountsFrom(sources.value, (work, ctx) => host.root(work, ctx));
          let signIns: readonly ResolvedSubscriptionAccount[] = [];
          const read = await service(async () => {
            signIns = addCliAccounts(await host.root((server) => resolveOwnerAccounts(callCtx, server, undefined, sourced), callCtx));
            return signIns;
          }, manual);
          accounts.set(await withEmails(withoutEmptyAccounts(read), signIns));
          switches.set(await host.root(autoSwitch, callCtx));
          return null;
        },
        async setAutoSwitch(change, callCtx) {
          await runtime.value.host.root(async (server) => (await server.get(AutoSwitch, {})).set(change, server), callCtx);
          switches.set(change.on);
          return null;
        },
      };
    },
    { admit: admitOwner },
  );

  host.serve(
    SubscriptionsWorkerReader,
    (_params, _principal, { session }, objSelf) => {
      const runtime = objSelf.registry(ServerRuntime);
      const sources = objSelf.registry(UsageSources);
      return {
        list: async ({ refresh, providerId }, callCtx) => {
          const { host } = runtime.value;
          const sourced = accountsFrom(sources.value, (work, ctx) => host.root(work, ctx));
          const accounts = await service(() => host.root((server) => resolveSessionAccounts(server, session, providerId, sourced), callCtx), refresh === true);
          if (accounts.length === 0) return { accounts, autoSwitch: false };
          // Use can be revoked while a slower provider is polling. Check all rows, including cached
          // and status-only ones, against a fresh permission snapshot without resolving secrets again.
          return host
            .root(async (server) => {
              const models = await sessionModels(server, session);
              const allowed = new Set(models.providers.value);
              return {
                accounts: accounts.filter((account) => allowed.has(account.providerId)),
                autoSwitch: await autoSwitch(server),
              };
            }, callCtx)
            .catch(() => ({ accounts: [], autoSwitch: false }));
        },
      };
    },
    {
      admit: (_params, principal) =>
        principal.kind === "worker" ? constant(allow({ session: principal.session })) : constant(deny("yassimba.subscriptions: worker reader only")),
    },
  );
});
