import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { collectedByKey, BACKGROUND_CONTEXT as context, defineFacet, type PluginName } from "@earendil-works/pi-roam/v1";
import type { ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { Preferences } from "@earendil-works/pi-roam/v1/server/preferences";
import { TEST_MODEL_PROVIDER, TEST_PLACES, testHarness, testPlugin, testServer } from "@earendil-works/pi-roam/v1/testing";
import { CODEMODE_TOOL_NAME, fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import {
  fetchAnthropicSubscriptionUsage,
  fetchCodexSubscriptionUsage,
  fetchDeepSeekUsage,
  fetchGitHubCopilotSubscriptionUsage,
  fetchMoonshotUsage,
  fetchOpenCodeGoSubscriptionUsage,
  fetchOpenRouterUsage,
  fetchRadiusUsage,
  fetchXaiSubscriptionUsage,
} from "../adapters.ts";
import { UsageSources } from "../contract.server.ts";
import { estimatedTimeToHitLimitSeconds, RailPanelPreference, usageWindowTiming } from "../contract.ts";
import { createSubscriptionService } from "../service.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

const preferencesStub = defineFacet((host) => {
  host.serve(Preferences, {
    compose: (entries, { report }) => collectedByKey(entries, ({ name }) => name, report),
  });
});

function jsonResponse(body: unknown, status = 200, headers?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

it("keeps Radius credentials on the configured HTTPS gateway and rejects invalid destinations before dispatch", async () => {
  const calls: string[] = [];
  const fetcher = async (url: string, init: RequestInit) => {
    calls.push(url);
    assert.equal(init.redirect, "error");
    if (url.endsWith("/context")) return jsonResponse({}, 404);
    return jsonResponse({
      currency: "USD",
      balance: { available: 2 },
      current_period: { ends_at: "", actual_charged: 0 },
    });
  };
  for (const raw of ["http://gateway.example", "https://invalid host", "ftp://gateway.example", "https://user@gateway.example"]) {
    await assert.rejects(fetchRadiusUsage("fixture", fetcher, raw), /must start with https/);
  }
  assert.equal(calls.length, 0);
  await fetchRadiusUsage("fixture", fetcher, "gateway.example:9443/v1");
  assert.deepEqual(calls, ["https://gateway.example:9443/v1/billing", "https://gateway.example:9443/v1/context"]);
});

const RADIUS_BILLING = {
  currency: "USD",
  balance: { available: 0 },
  current_period: { ends_at: "2027-01-01T00:00:00Z", actual_charged: 0 },
};
const RADIUS_CONTEXT = { actor: { principal_id: "usr_me" }, organization: { id: "org_1" } };

it("reads the monthly credit of the signed-in person's own Radius seat, apart from the balance", async () => {
  const calls: string[] = [];
  const usage = await fetchRadiusUsage("fixture", async (url) => {
    calls.push(new URL(url).pathname);
    if (url.endsWith("/context")) return jsonResponse(RADIUS_CONTEXT);
    if (!url.endsWith("/membership")) return jsonResponse(RADIUS_BILLING);
    return jsonResponse({
      tiers: [{ id: "tier_2", label: "Pro" }],
      membership: {
        current_period_start: "2026-12-23T00:00:00.000Z",
        current_period_end: "2027-01-23T00:00:00.000Z",
      },
      seats: [
        { principal_id: "usr_other", tier: "tier_2", allowance: 40, used: 39 },
        { principal_id: "usr_me", tier: "tier_2", allowance: 40, used: 10 },
      ],
    });
  });
  assert.deepEqual(calls, ["/v1/billing", "/v1/context", "/v1/organizations/org_1/billing/membership"]);
  assert.equal(usage.plan, "Pro");
  assert.equal(usage.windows[0]?.usedPercent, 25);
  assert.equal(usage.windows[0]?.durationSeconds, 31 * 86400);
  assert.deepEqual(usage.details, [{ label: "Plan credit left", value: "$30.00 of $40.00" }]);
  assert.equal(usage.balance?.available, 0);
});

it("shows Radius's balance alone without a plan, but never takes a failed plan read for no plan", async () => {
  const answering = (membership: () => Response) => async (url: string) =>
    url.endsWith("/context") ? jsonResponse(RADIUS_CONTEXT) : url.endsWith("/membership") ? membership() : jsonResponse(RADIUS_BILLING);
  for (const none of [() => jsonResponse({ tiers: [], membership: null, seats: [] }), () => jsonResponse({}, 403), () => jsonResponse({}, 404)]) {
    const usage = await fetchRadiusUsage("fixture", answering(none));
    assert.deepEqual(usage.windows, []);
    assert.equal(usage.balance?.available, 0);
  }
  await assert.rejects(
    fetchRadiusUsage(
      "fixture",
      answering(() => jsonResponse({}, 503)),
    ),
    /HTTP 503/,
  );
});

it("normalises payloads across all eleven Pi Roam subscription and credit usage adapters", async () => {
  const anthropic = await fetchAnthropicSubscriptionUsage("tok-ant", async () =>
    jsonResponse({
      five_hour: { utilization: 42, resets_at: "2026-12-23T20:00:00Z" },
      seven_day_opus: { utilization: 18, resets_at: "2026-12-28T00:00:00Z" },
      extra_usage: { is_enabled: true },
    }),
  );
  assert.equal(anthropic.windows.length, 2);
  assert.equal(anthropic.windows[0]?.limitName, "Claude");
  assert.equal(anthropic.windows[0]?.kind, "primary");
  assert.equal(anthropic.details?.[0]?.value, "On");

  const fakeJwt = `eyJhbGciOiJub25lIn0.${Buffer.from(JSON.stringify({ "https://api.openai.com/auth": { chatgpt_account_id: "acct_123" } })).toString(
    "base64url",
  )}.sig`;
  const codex = await fetchCodexSubscriptionUsage(fakeJwt, async (_url, init) => {
    const h = new Headers(init.headers);
    assert.equal(h.get("ChatGPT-Account-Id"), "acct_123");
    return jsonResponse({
      plan_type: "pro",
      rate_limit: {
        allowed: true,
        limit_reached: false,
        primary_window: { used_percent: 31, limit_window_seconds: 18_000, reset_at: 1_798_060_000 },
      },
      credits: { unlimited: false, balance: "120.5" },
    });
  });
  assert.equal(codex.plan, "pro");
  assert.equal(codex.windows[0]?.usedPercent, 31);
  assert.equal(codex.credits?.balance, "120.5");

  const copilot = await fetchGitHubCopilotSubscriptionUsage("gho_123", async () =>
    jsonResponse({
      login: "octocat",
      chat_enabled: true,
      organization_login_list: ["acme"],
      copilot_plan: "enterprise",
      token_based_billing: true,
      quota_reset_date_utc: "2027-01-01T00:00:00Z",
      quota_snapshots: {
        premium_interactions: {
          entitlement: 1_000_000,
          remaining: 285_825.7,
          percent_remaining: 28.5,
          credits_used: 713_133,
          overage_permitted: true,
          snapshot_id: "snap_extra_field",
        },
      },
    }),
  );
  assert.equal(copilot.plan, "enterprise");
  assert.equal(copilot.windows[0]?.usedPercent, 71.5);

  const opencode = await fetchOpenCodeGoSubscriptionUsage("oc_123", async () =>
    jsonResponse({
      usage: {
        rolling: { status: "ok", percent: 25, resetsAt: "2026-12-23T21:00:00Z" },
        weekly: { status: "ok", percent: 12, resetsAt: "2026-12-28T00:00:00Z" },
        monthly: { status: "ok", percent: 8, resetsAt: "2027-01-01T00:00:00Z" },
      },
    }),
  );
  assert.equal(opencode.windows.length, 3);

  const radius = await fetchRadiusUsage("rad_123", async (url) =>
    url.endsWith("/context")
      ? jsonResponse({}, 404)
      : jsonResponse({
          currency: "USD",
          balance: { available: 42.5 },
          current_period: { ends_at: "2027-01-01T00:00:00Z", actual_charged: 7.5 },
        }),
  );
  assert.equal(radius.balance?.available, 42.5);
  assert.equal(radius.balance?.monthSpend, 7.5);

  const xai = await fetchXaiSubscriptionUsage("xai_123", async () =>
    jsonResponse({
      subscriptionTier: "SuperGrok",
      config: {
        currentPeriod: { start: "2026-12-01T00:00:00Z", end: "2027-01-01T00:00:00Z" },
        creditUsagePercent: 55,
        prepaidBalance: { val: 1500 },
      },
    }),
  );
  assert.equal(xai.plan, "SuperGrok");
  assert.equal(xai.windows[0]?.usedPercent, 55);
  assert.equal(xai.balance?.available, 15);

  const openrouter = await fetchOpenRouterUsage("or_123", async () =>
    jsonResponse({
      data: {
        usage: 15,
        limit: 50,
        limit_remaining: 35,
        usage_monthly: 10,
      },
    }),
  );
  assert.equal(openrouter.windows[0]?.usedPercent, 30);
  assert.equal(openrouter.balance?.available, 35);

  const deepseek = await fetchDeepSeekUsage("ds_123", async () =>
    jsonResponse({
      is_available: true,
      balance_infos: [{ currency: "USD", total_balance: "18.75", topped_up_balance: "20.00", granted_balance: "0.00" }],
    }),
  );
  assert.equal(deepseek.balance?.currency, "USD");
  assert.equal(deepseek.balance?.available, 18.75);

  const moonshot = await fetchMoonshotUsage("ms_123", async () =>
    jsonResponse({
      data: { available_balance: 32.4, cash_balance: 30.0, voucher_balance: 2.4 },
    }),
  );
  assert.equal(moonshot.balance?.currency, "USD");
  assert.equal(moonshot.balance?.available, 32.4);

  const moonshotCn = await fetchMoonshotUsage(
    "ms_cn_123",
    async (url) => {
      assert.equal(url, "https://api.moonshot.cn/v1/users/me/balance");
      return jsonResponse({ data: { available_balance: 88.0 } });
    },
    "cn",
  );
  assert.equal(moonshotCn.balance?.currency, "CNY");
  assert.equal(moonshotCn.balance?.available, 88);
});

it("keeps ChatGPT sign-in separate from Codex usage, including on manual refresh", async () => {
  const direct = {
    providerId: "direct" as ProviderId,
    accountName: "OpenAI",
    provider: "openai",
    status: "signedIn",
    // Simulate the old resolver passing a direct token without a Codex account claim.
    token: "header.e30.signature",
  } as const;
  const codex = {
    providerId: "codex" as ProviderId,
    accountName: "OpenAI Codex",
    provider: "openai-codex",
    token: "codex-token",
    accountId: "codex-account",
  } as const;
  const requests: string[][] = [];
  const poll = createSubscriptionService({
    fetcher: async (url, init) => {
      const headers = new Headers(init.headers);
      const auth = headers.get("Authorization");
      requests.push([url, auth ?? "", headers.get("ChatGPT-Account-Id") ?? ""]);
      if (auth !== "Bearer codex-token") return jsonResponse({}, 401);
      return jsonResponse({ plan_type: "pro" });
    },
  });

  const [chatgpt, metered] = await poll(async () => [direct, codex]);
  assert.equal(chatgpt?.error, null);
  assert.equal(chatgpt?.usage, null);
  assert.equal(chatgpt?.providerId, direct.providerId);
  assert.equal(metered?.usage?.plan, "pro");
  assert.deepEqual(await poll(async () => [direct], true), [chatgpt]);
  assert.deepEqual(requests, [["https://chatgpt.com/backend-api/wham/usage", "Bearer codex-token", "codex-account"]]);
  assert.ok(!JSON.stringify(chatgpt).includes(direct.token));
});

it("asks for ChatGPT sign-in only when Pi Roam requires it", async () => {
  const [account] = await createSubscriptionService()(async () => [
    { providerId: "direct" as ProviderId, accountName: "Work", provider: "openai", status: "signInAgain" },
  ]);
  assert.equal(account?.error, "Your OpenAI sign-in no longer works. Sign in again under Global.");
  assert.equal(account?.usage, null);
});

it("computes linear pacing, caches with Retry-After cooldowns, and scrubs secrets from errors", async () => {
  const timing = usageWindowTiming(
    {
      limitName: "Claude",
      meteredFeature: null,
      kind: "primary",
      usedPercent: 60,
      durationSeconds: 3600,
      resetsAt: "2026-12-23T18:00:00Z",
    },
    new Date("2026-12-23T17:30:00Z"),
  );
  assert.equal(timing.state, "active");
  if (timing.state === "active") {
    assert.equal(Math.round(timing.elapsedPercent), 50);
    assert.equal(Math.round(timing.paceDifferencePoints ?? 0), 10);
  }
  const est = estimatedTimeToHitLimitSeconds({
    reported: {
      limitName: "Claude",
      meteredFeature: null,
      kind: "primary",
      usedPercent: 60,
      durationSeconds: 3600,
      resetsAt: "2026-12-23T18:00:00Z",
    },
    timing,
  });
  assert.equal(Math.round(est), 1200);

  let clock = 1_000_000;
  let calls = 0;
  let shouldFail = false;
  const p1 = "prov-ant-1" as ProviderId;

  const work = async () => [{ providerId: p1, accountName: "Anthropic Work", provider: "anthropic", token: "secret-ant-token" } as const];
  const poll = createSubscriptionService({
    now: () => clock,
    fetcher: async () => {
      calls++;
      if (shouldFail) {
        return jsonResponse({ error: "rate limited Bearer secret-ant-token" }, 429, { "Retry-After": "120" });
      }
      return jsonResponse({
        five_hour: { utilization: 25, resets_at: "2026-12-23T20:00:00Z" },
      });
    },
  });

  const first = await poll(work);
  assert.equal(calls, 1);
  assert.equal(first[0]?.accountName, "Anthropic Work");
  assert.equal(first[0]?.stale, false);

  // Within 60s Anthropic cooldown, even manual=true returns cached result without hitting upstream
  clock += 30_000;
  await poll(work, true);
  assert.equal(calls, 1);

  // Past 60s cooldown, manual=true refreshes; on 429, preserves cached usage as stale and honours Retry-After
  clock += 35_000;
  shouldFail = true;
  const staleRes = await poll(work, true);
  assert.equal(calls, 2);
  assert.equal(staleRes[0]?.stale, true);
  assert.equal(staleRes[0]?.usage?.windows[0]?.usedPercent, 25);
  assert.ok(!staleRes[0]?.error?.includes("secret-ant-token"));
});

it("builds, loads the server facet, and answers yassimba__subscriptions__status in Code Mode", async () => {
  const isolated = await mkdtemp(join(tmpdir(), "subscriptions-isolated-"));
  await cp(ROOT, join(isolated, "subscriptions"), { recursive: true });
  const pluginDir = join(isolated, "subscriptions");
  const tested = await testPlugin(pluginDir, { kind: "server", stubs: [{ name: "pi.preferences", facet: preferencesStub }] }, context);
  try {
    const declared = (await tested.host.registry(Preferences, context)).value;
    assert.equal(declared.get(RailPanelPreference.name)?.value.default, true);
  } finally {
    await tested.close(context);
  }

  const server = await testServer({ plugins: [pluginDir, TEST_MODEL_PROVIDER, TEST_PLACES] }, context);
  try {
    const harness = await testHarness(server, { plugins: [pluginDir, TEST_PLACES] }, context);
    try {
      harness.respond([
        () =>
          fauxAssistantMessage(
            fauxToolCall(CODEMODE_TOOL_NAME, {
              code: `return (await tools.yassimba__subscriptions__status({})).accounts.length + " metered"`,
            }),
            { stopReason: "toolUse" },
          ),
        () => fauxAssistantMessage("Read the limits."),
      ]);
      const sub = await harness.ask("Read the limits", context);
      assert.equal(sub.status, "done");
      assert.match(harness.results()[0]?.text ?? "", /0 metered/);
    } finally {
      await harness.close(context);
    }
  } finally {
    await server.close(context);
    await rm(isolated, { recursive: true, force: true });
  }
});

it("takes sources from a plugin that has the interface from Loom's package, and also loads without Loom", async () => {
  const isolated = await mkdtemp(join(tmpdir(), "subscriptions-sources-"));
  const pluginDir = join(isolated, "subscriptions");
  const contributor = join(isolated, "acme-gateway");
  await cp(ROOT, pluginDir, { recursive: true });
  await mkdir(contributor);
  const manifest = { name: "acme.gateway", version: "1.0.0", title: "Gateway", description: "Reads a gateway." };
  await writeFile(join(contributor, "plugin.json"), JSON.stringify(manifest));
  await writeFile(join(contributor, "package.json"), JSON.stringify({ type: "module", dependencies: { "@yassimba/loom": "*" } }));
  // Only what npm publishes of the interface.
  const repo = join(ROOT, "../..");
  const { name, exports, files } = JSON.parse(await readFile(join(repo, "package.json"), "utf8")) as { name: string; exports: object; files: string[] };
  const published = join(contributor, "node_modules/@yassimba/loom");
  for (const file of files.filter((it) => it.startsWith("extensions/subscriptions/"))) await cp(join(repo, file), join(published, file));
  await mkdir(published, { recursive: true });
  await writeFile(join(published, "package.json"), JSON.stringify({ name, exports, type: "module" }));
  await writeFile(
    join(contributor, "server.ts"),
    `import { defineFacet } from "@earendil-works/pi-roam/v1";
import { UsageSources } from "@yassimba/loom/subscriptions";
export default defineFacet((_host, self) => {
  self.contribute(UsageSources, [{ kind: "pi.providers.compatible", read: async () => null }]);
});
`,
  );
  try {
    const both = await testServer({ plugins: [pluginDir, contributor, TEST_MODEL_PROVIDER, TEST_PLACES] }, context);
    try {
      const sources = (await both.host.registry(UsageSources, context)).value;
      assert.deepEqual(
        sources.map(({ kind }) => kind),
        ["pi.providers.compatible"],
      );
      assert.deepEqual(both.errors, []);
    } finally {
      await both.close(context);
    }
    const alone = await testServer({ plugins: [contributor, TEST_MODEL_PROVIDER, TEST_PLACES] }, context);
    try {
      const { plugins } = (await alone.host.registry(ServerRuntime, context)).value;
      assert.equal(plugins.rows().byName("acme.gateway" as PluginName)?.verdict.kind, "chosen");
      // Pi only notes in its log that nobody reads the sources.
      assert.equal(alone.errors.length, 1);
      assert.match(JSON.stringify(alone.errors), /"registry_undeclared"/);
    } finally {
      await alone.close(context);
    }
  } finally {
    await rm(isolated, { recursive: true, force: true });
  }
});
