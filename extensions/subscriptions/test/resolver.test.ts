import assert from "node:assert/strict";
import { it } from "node:test";
import {
  BACKGROUND_CONTEXT,
  type Ctx,
  constant,
  type KindName,
  type PiRoamPrincipal,
  RolePlaces,
  type SessionId,
  ThingsList,
  Workspace,
} from "@earendil-works/pi-roam/v1";
import { builtInKindOf, ModelProvider, type ProviderId, SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { admitOwner, OneThing, ThingRecords, Things } from "@earendil-works/pi-roam/v1/server";
import { Secrets } from "@earendil-works/pi-roam/v1/server/secrets";
import { fetchCodexSubscriptionUsage } from "../adapters.ts";
import { AutoSwitch } from "../auto-switch.ts";
import { addCliAccounts } from "../cli-accounts.ts";
import { type UsageSource, UsageSources } from "../contract.server.ts";
import { type SubscriptionAccount, Subscriptions, SubscriptionsWorkerReader, type SubscriptionUsage, type UsageWindow } from "../contract.ts";
import facet, { accountsFrom, resolveOwnerAccounts, resolveSessionAccounts } from "../server.ts";
import { createSubscriptionService } from "../service.ts";

const direct = "direct" as ProviderId;
const codex = "codex" as ProviderId;
const work = "work" as SessionId;
const home = "home" as SessionId;
const types = new Map([
  [direct, "openai"],
  [codex, "openai-codex"],
  ["key", "openrouter"],
  ["radius", "radius"],
  ["copilot", "github-copilot"],
  ["gateway", "compatible"],
]);
const rows = [...types].map(([thing, type]) => ({
  thing,
  name: thing,
  kind: thing === "radius" ? "pi.radius.models" : `pi.providers.${type}`,
  implements: ModelProvider.name,
}));

// Stand in for the actual server contracts. Keep the listed rows deliberately wider than the live Use grants.
function providers() {
  const calls: string[] = [];
  const grants = new Map<string, string[]>([
    [work, [direct]],
    [home, [codex]],
  ]);
  const state = {
    method: "oauth",
    status: "signedIn",
    source: "stored",
    where: "file",
    expires: Date.now() + 120000,
    access: "fake-access",
    accountId: "test-account",
    refresh: () => {},
    multiple: false,
    enterpriseUrl: undefined as string | undefined,
  };
  const server = {
    ...BACKGROUND_CONTEXT,
    get: async (contract: unknown, { thing, workspace, agents }: { thing: string; workspace: string; agents: string }) => {
      if (contract === SessionModels) {
        calls.push(`scope:${workspace}:${agents}`);
        if (!grants.has(workspace)) throw new Error("Unavailable");
        return {
          complete: constant(true),
          providers: {
            get value() {
              return grants.get(workspace);
            },
          },
          listed: constant({ rows: rows.map((r) => ({ provider: r.thing, name: r.name })) }),
        };
      }
      if (contract === Things)
        return {
          kindOf: async ({ thing }: { thing: string }) => {
            calls.push(`kind:${thing}`);
            return rows.find((r) => r.thing === thing)?.kind;
          },
        };
      if (contract === AutoSwitch) return { on: async () => false };
      if (contract === OneThing) return { thing: constant("radius-account") };
      if (contract === ThingRecords)
        return {
          records: {
            ofThing: {
              page: async ({ thing }: { thing: string }) => {
                calls.push(`records:${thing}`);
                if (thing === "key") return { items: [] };
                return { items: state.multiple ? [{ token: "a" }, { token: "b" }] : [{ token: "a" }] };
              },
            },
          },
        };
      if (contract === Secrets)
        return {
          get: async ({ thing }: { thing: string }) => {
            calls.push(`vault:${thing}`);
            return new TextEncoder().encode(
              JSON.stringify({
                type: "oauth",
                access: state.access,
                expires: state.expires,
                accountId: state.accountId,
                ...(thing === "copilot" ? { refresh: "github-token", enterpriseUrl: state.enterpriseUrl } : {}),
              }),
            );
          },
        };
      const providerType = types.get(thing);
      if (providerType && contract === builtInKindOf(providerType)?.contract) {
        calls.push(`metadata:${thing}`);
        return {
          info: state.method === "missing" ? undefined : constant({ providerType, method: state.method, status: state.status }),
          get source() {
            return state.source === "missing" ? undefined : constant({ kind: state.source, where: state.where });
          },
          authorize: async () => {
            calls.push(`authorize:${thing}`);
            state.refresh();
            return { auth: { apiKey: "configured-key" } };
          },
        };
      }
      throw new Error("Unexpected server contract");
    },
  } as unknown as Ctx<PiRoamPrincipal>;
  const owner = {
    ...BACKGROUND_CONTEXT,
    get: async (contract: unknown) => {
      if (contract === Workspace) return { info: constant({ workspace: "root" }) };
      if (contract === RolePlaces) return { list: constant({ rows: [] }) };
      if (contract === ThingsList) return { list: constant({ rows }) };
      throw new Error("Owner context cannot access credentials");
    },
  } as unknown as Ctx<PiRoamPrincipal>;
  return { calls, server, owner, state, grants };
}

it("classifies stored OAuth using both public fields before inspecting any OpenAI or Codex secret", async () => {
  for (const id of [direct, codex]) {
    for (const settings of [
      { source: "config-value", where: "file" },
      { source: "config-value", where: "app" },
      { source: "none" },
      { source: "missing" },
      { method: "missing" },
      { method: "api_key" },
    ]) {
      const { calls, owner, server, state } = providers();
      Object.assign(state, settings);
      assert.deepEqual(await resolveOwnerAccounts(owner, server, id), []);
      assert.deepEqual(calls, [`metadata:${id}`]);
    }
  }
});

it("returns direct OAuth status only; a targeted read never opens the vault or refreshes Codex", async () => {
  const { calls, owner, server, state } = providers();
  for (const status of ["signedIn", "signInAgain"]) {
    state.status = status;
    assert.deepEqual(await resolveOwnerAccounts(owner, server, direct), [
      { providerId: direct, thingKind: "pi.providers.openai", accountName: direct, provider: "openai", status },
    ]);
  }
  assert.deepEqual(calls, ["metadata:direct", "metadata:direct"]);
});

it("uses only fresh persisted Codex auth and its matching account after refresh", async () => {
  const { calls, server, state } = providers();
  state.expires = 1;
  assert.deepEqual(await resolveSessionAccounts(server, home), []);
  assert.ok(calls.includes("authorize:codex"));
  state.refresh = () => {
    state.expires = Date.now() + 120000;
    state.access = "rotated";
    state.accountId = "rotated-id";
  };
  const [account] = await resolveSessionAccounts(server, home);
  assert.ok(account && account.provider === "openai-codex");
  assert.equal(account.token, "rotated");
  assert.equal(account.accountId, "rotated-id");
  state.multiple = true;
  assert.deepEqual(await resolveSessionAccounts(server, home), []);
  state.multiple = false;
  state.expires = 1;
  state.refresh = () => {
    state.source = "config-value";
    state.expires = Date.now() + 120000;
  };
  calls.length = 0;
  assert.deepEqual(await resolveSessionAccounts(server, home), []);
  assert.equal(calls.filter((c) => c === "vault:codex").length, 1);
  const claim = Buffer.from(JSON.stringify({ "https://api.openai.com/auth": { chatgpt_account_id: "other" } })).toString("base64url");
  let requests = 0;
  await assert.rejects(
    fetchCodexSubscriptionUsage(
      `h.${claim}.sig`,
      async () => {
        requests++;
        return new Response();
      },
      "old",
    ),
    /uses another account/,
  );
  assert.equal(requests, 0);
});

it("retains key-based adapters and resolves the singleton Radius account only with model Use", async () => {
  const { server, state, grants, calls } = providers();
  state.source = "config-value";
  grants.set(work, ["key", "radius"]);
  const [key, radius] = await resolveSessionAccounts(server, work);
  assert.ok(key && key.provider === "openrouter" && key.token === "configured-key");
  assert.ok(radius && radius.provider === "radius" && radius.token === "fake-access");
  assert.deepEqual(
    calls.filter((c) => c.startsWith("vault")),
    ["vault:radius-account"],
  );
});

it("reads Copilot's usage with a sign-in to Pi, also of a company's GitHub, and leaves the GitHub CLI alone", async () => {
  for (const [enterpriseUrl, address] of [
    [undefined, "https://api.github.com/copilot_internal/user"],
    ["acme.ghe.com", "https://api.acme.ghe.com/copilot_internal/user"],
  ] as const) {
    const { owner, server, state } = providers();
    state.enterpriseUrl = enterpriseUrl;
    // Pi's own token for the models runs out every half hour; usage is read with the GitHub one.
    state.expires = 1;
    const asked: unknown[] = [];
    const read = createSubscriptionService({
      fetcher: async (url, init) => {
        asked.push([url, new Headers(init.headers).get("Authorization")]);
        return Response.json({ copilot_plan: "individual_pro", quota_snapshots: { premium_interactions: { entitlement: 300, percent_remaining: 60 } } });
      },
    });
    const accounts = (await read(async () => addCliAccounts(await resolveOwnerAccounts(owner, server, "copilot" as ProviderId)))).filter(
      ({ provider }) => provider === "github-copilot",
    );
    assert.deepEqual(asked, [[address, "token github-token"]]);
    assert.deepEqual(
      accounts.map(({ providerId, usage }) => [providerId, usage?.plan, usage?.windows[0]?.usedPercent]),
      [["copilot", "individual_pro", 40]],
    );
  }
});

function workerReader(server: Ctx<PiRoamPrincipal>, sources: readonly UsageSource[] = []) {
  type Reader = {
    list: (args: { refresh: boolean; providerId?: ProviderId }, ctx: unknown) => Promise<{ accounts: SubscriptionAccount[] }>;
  };
  type Admission = { kind: string; value?: { session: string } };
  type Factory = (params: object, principal: object, admitted: object, self: object) => Reader;
  type Options = { admit: (params: object, principal: object) => { value: Admission } };
  let factory!: Factory;
  let options!: Options;
  const host = {
    serve(contract: unknown, make: Factory, policy: Options) {
      if (contract === Subscriptions) assert.equal(policy.admit, admitOwner);
      if (contract === SubscriptionsWorkerReader) {
        factory = make;
        options = policy;
      }
    },
  };
  facet.setup(host as unknown as Parameters<typeof facet.setup>[0], { contribute: () => {} } as unknown as Parameters<typeof facet.setup>[1]);
  for (const kind of ["server", "person"]) assert.equal(options.admit({}, { kind }).value.kind, "deny");
  function reader(session: string) {
    const principal = { kind: "worker", session };
    const admission = options.admit({}, principal).value;
    assert.deepEqual(admission, { kind: "allow", value: { session } });
    const runtime = { host: { root: async (fn: (ctx: unknown) => Promise<unknown>) => fn(server) } };
    const service = factory({}, principal, admission.value!, {
      registry: (token: unknown) => ({ value: token === UsageSources ? sources : runtime }),
    });
    return async (providerId?: ProviderId) => (await service.list({ refresh: true, ...(providerId ? { providerId } : {}) }, BACKGROUND_CONTEXT)).accounts;
  }
  return reader;
}

it("binds the worker reader to its authenticated session and filters before metadata, credentials and usage", async (t) => {
  const { server, calls, grants } = providers();
  let requests = 0;
  t.mock.method(globalThis, "fetch", async () => {
    requests++;
    return Response.json({ plan_type: "pro" });
  });
  const reader = workerReader(server);
  const one = reader(work),
    two = reader(home);
  assert.deepEqual(await one(codex), []);
  assert.deepEqual(await reader("missing")(), []);
  assert.deepEqual(calls, ["scope:work:own", "scope:missing:own"]);
  assert.deepEqual(
    (await one()).map((a) => a.providerId),
    [direct],
  );
  assert.equal(requests, 0);
  assert.ok(!calls.some((c) => /codex|vault|authorize/.test(c)));
  const accounts = await two();
  assert.deepEqual(
    accounts.map((a) => [a.providerId, a.usage?.plan]),
    [[codex, "pro"]],
  );
  assert.doesNotMatch(JSON.stringify(accounts), /fake-access|test-account/);
  assert.equal(requests, 1);
  calls.length = 0;
  grants.set(home, []);
  assert.deepEqual(await two(), []);
  assert.deepEqual(calls, ["scope:home:own"]);
  assert.equal(requests, 1);
  grants.set(work, [codex]);
  assert.deepEqual(
    (await one()).map((a) => a.usage?.plan),
    ["pro"],
  );
  assert.equal(requests, 1, "another chat takes the answer already there");
});

it("drops a ready status row when its Use grant is revoked during another provider's fetch", async (t) => {
  const { server, grants, calls } = providers();
  grants.set(work, [direct, codex]);
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  t.mock.method(globalThis, "fetch", async () => {
    started.resolve();
    await release.promise;
    return Response.json({ plan_type: "pro" });
  });
  const pending = workerReader(server)(work)();
  await started.promise;
  grants.set(work, [codex]);
  release.resolve();
  assert.deepEqual(
    (await pending).map((a) => a.providerId),
    [codex],
  );
  // Initial read and Codex's credential recheck only; final scope checking cannot open the vault.
  assert.deepEqual(
    calls.filter((c) => c.startsWith("vault:")),
    ["vault:codex", "vault:codex"],
  );
});

const BUDGET: UsageWindow = { limitName: "Budget", meteredFeature: null, kind: "primary", usedPercent: 12, durationSeconds: null, resetsAt: null };
const USAGE: SubscriptionUsage = {
  plan: null,
  checkedAt: "2026-12-23T16:00:00Z",
  allowed: null,
  limitReached: null,
  windows: [BUDGET],
};
const compatible = "pi.providers.compatible" as KindName;
const gateway = "gateway" as ProviderId;

it("shows what another plugin reads for a provider, by the first source that knows it", async () => {
  const { owner, server } = providers();
  const asked: string[] = [];
  const source = (name: string, kind: KindName, answer: Awaited<ReturnType<UsageSource["read"]>>): UsageSource => ({
    kind,
    read: async (provider, ctx) => {
      assert.equal(ctx, server);
      asked.push(`${name}:${provider}`);
      return answer;
    },
  });
  const read = (...sources: UsageSource[]) =>
    createSubscriptionService()(() =>
      resolveOwnerAccounts(
        owner,
        server,
        gateway,
        accountsFrom(sources, (work) => work(server)),
      ),
    );
  assert.deepEqual(await read(), [], "nobody reads it");
  assert.deepEqual(await read(source("a", compatible, null)), [], "nobody knows it");
  asked.length = 0;
  assert.deepEqual(await read(source("other", "acme.x.y" as KindName, USAGE), source("a", compatible, null), source("b", compatible, USAGE)), [
    { providerId: gateway, thingKind: compatible, accountName: "gateway", provider: "other", usage: USAGE, stale: false, error: null },
  ]);
  assert.deepEqual(asked, ["a:gateway", "b:gateway"]);
});

it("shows a source's own failure, but never the text of what it threw or data the page can't take", async () => {
  const { owner, server } = providers();
  const failing = async (read: UsageSource["read"]) =>
    (
      await createSubscriptionService()(() =>
        resolveOwnerAccounts(
          owner,
          server,
          gateway,
          accountsFrom([{ kind: compatible, read }], (work) => work(server)),
        ),
      )
    ).map(({ usage, error }) => [usage, error]);
  assert.deepEqual(await failing(async () => ({ error: "Your key ran out." })), [[null, "Your key ran out."]]);
  assert.deepEqual(await failing(() => Promise.reject(new Error("refused sk-secret"))), [[null, "Couldn't check your usage. Try again later."]]);
  assert.deepEqual(await failing(async () => ({ ...USAGE, windows: [{ ...BUDGET, usedPercent: Number.NaN }] })), [
    [null, "The plugin that reads this usage sent data that Loom can't read."],
  ]);
});

it("asks the next source when one fails, and shows the failure only when none knows the provider", async () => {
  const { owner, server } = providers();
  const read = async (...reads: UsageSource["read"][]) => {
    const sources = reads.map((read) => ({ kind: compatible, read }));
    const accounts = await createSubscriptionService()(() =>
      resolveOwnerAccounts(
        owner,
        server,
        gateway,
        accountsFrom(sources, (work) => work(server)),
      ),
    );
    return accounts.map(({ usage, error }) => [usage, error]);
  };
  const broken = () => Promise.reject(new Error("refused sk-secret"));
  assert.deepEqual(await read(broken, async () => USAGE), [[USAGE, null]]);
  assert.deepEqual(await read(broken, async () => null), [[null, "Couldn't check your usage. Try again later."]]);
  // A source that answers with a failure knows the provider.
  assert.deepEqual(
    await read(
      async () => ({ error: "Your key ran out." }),
      async () => USAGE,
    ),
    [[null, "Your key ran out."]],
  );
});

it("asks a source only for a provider the session may use", async () => {
  const { server, grants } = providers();
  let reads = 0;
  const read = async () => {
    reads++;
    return USAGE;
  };
  const list = workerReader(server, [{ kind: compatible, read }])(work);
  assert.deepEqual(await list(gateway), []);
  assert.equal(reads, 0);
  grants.set(work, [gateway]);
  assert.deepEqual(
    (await list(gateway)).map(({ provider, usage }) => [provider, usage]),
    [["other", USAGE]],
  );
});
