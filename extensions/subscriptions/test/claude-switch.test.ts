import assert from "node:assert/strict";
import { it } from "node:test";
import type { ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { fetchAnthropicSubscriptionUsage } from "../adapters.ts";
import { createClaudeSwitch, type FailedRequest } from "../claude-switch.ts";
import type { SubscriptionAccount, SubscriptionUsage, UsageWindow } from "../contract.ts";

const REFUSED = '429 {"type":"error","error":{"type":"rate_limit_error","message":"…"}}';
const failed: FailedRequest = { error: REFUSED, provider: "full", model: "claude-opus-5", at: 0, isStillChosen: () => true };

function limit(usedPercent: number, model?: string): UsageWindow {
  return {
    limitName: model ?? "Claude",
    meteredFeature: model?.toLowerCase() ?? null,
    kind: "primary",
    usedPercent,
    durationSeconds: 18_000,
    resetsAt: null,
  };
}

function claude(name: string, windows: UsageWindow[], more: Partial<SubscriptionAccount> = {}, usage: Partial<SubscriptionUsage> = {}): SubscriptionAccount {
  return {
    providerId: name as ProviderId,
    accountName: name,
    provider: "anthropic",
    usage: { plan: null, checkedAt: "", allowed: null, limitReached: null, extraUsage: false, windows, ...usage },
    stale: false,
    error: null,
    ...more,
  };
}

const full = claude("full", [limit(100)]);

/** Where a chat on `full` goes on, among `others`; `latest` is what a new reading of an account says. */
async function next(
  others: SubscriptionAccount[],
  { request = {}, latest = {} as Record<string, SubscriptionAccount>, on = true, decide = createClaudeSwitch() } = {},
) {
  const accounts = [full, ...others];
  return decide(
    { ...failed, ...request },
    {
      accounts: async () => ({ accounts, autoSwitch: on }),
      latest: async (id) => latest[id] ?? accounts.find(({ providerId }) => providerId === id),
      offers: (id) => id !== "without-model",
    },
  );
}

it("goes on with the account that has the most room", async () => {
  assert.equal(await next([claude("half", [limit(50)]), claude("fresh", [limit(5)])]), "fresh");
});

it("stays when nobody turned it on, for another failure, on another provider, and once someone chose for themselves", async () => {
  const fresh = claude("fresh", [limit(5)]);
  assert.equal(await next([fresh], { on: false }), undefined);
  for (const error of ['529 {"type":"error","error":{"type":"overloaded_error"}}', "Request req_4291 failed", undefined])
    assert.equal(await next([fresh], { request: { error } }), undefined, error);
  assert.equal(await next([{ ...fresh, providerId: "gpt" as ProviderId, provider: "openai-codex" }]), undefined);
  assert.equal(await next([fresh], { request: { provider: "gone" } }), undefined);
  assert.equal(await next([fresh], { request: { isStillChosen: () => false } }), undefined);
  let asked = 0;
  assert.equal(await next([fresh], { request: { isStillChosen: () => asked++ === 0 } }), undefined, "chosen while the accounts were read");
});

it("never goes on with an account that can cost extra, or doesn't say", async () => {
  const saying = (usage: Partial<SubscriptionUsage>, more: Partial<SubscriptionAccount> = {}) => [claude("room", [limit(1)], more, usage)];
  assert.equal(await next(saying({ extraUsage: false })), "room");
  assert.equal(await next(saying({ extraUsage: true })), undefined);
  assert.equal(await next(saying({ extraUsage: undefined })), undefined);
  assert.equal(await next(saying({}, { stale: true })), undefined);
  assert.equal(await next(saying({}, { usage: null })), undefined);
});

it("asks an account again before it goes on with it, as a reading can be minutes old", async () => {
  const [best, second] = [claude("best", [limit(1)]), claude("second", [limit(40)])];
  const paysNow = claude("best", [limit(1)], {}, { extraUsage: true });
  assert.equal(await next([best, second], { latest: { best: paysNow } }), "second");
  assert.equal(await next([best], { latest: { best: claude("best", [limit(100)]) } }), undefined);
});

it("passes over accounts that are full, refused lately or don't have the model", async () => {
  assert.equal(await next([claude("alsofull", [limit(100)]), claude("without-model", [limit(1)])]), undefined);
  const decide = createClaudeSwitch();
  const other = claude("other", [limit(10)]);
  const back = { decide, request: { provider: "other" } };
  assert.equal(await next([other], { decide }), "other");
  assert.equal(await next([other], back), undefined, "both refused");
  const later = { decide, request: { provider: "other", at: 6 * 60_000 } };
  assert.equal(await next([other, claude("third", [limit(20)])], later), "third");
});

it("counts a limit on a model for that model, by the name that Anthropic gives it", async () => {
  const usageWith = (display_name: string) =>
    fetchAnthropicSubscriptionUsage("token", async () =>
      Response.json({
        five_hour: { utilization: 10 },
        extra_usage: { is_enabled: false },
        limits: [{ kind: "weekly_scoped", group: "weekly", percent: 100, scope: { model: { display_name } } }],
      }),
    );
  for (const [name, model] of [
    ["Opus", "claude-opus-5"],
    ["Opus 5", "claude-opus-5"],
    ["Claude Opus 4.5", "claude-opus-4-5-20251101"],
  ] as const) {
    const usedUp = claude("usedup", [], { usage: await usageWith(name) });
    assert.equal(await next([usedUp], { request: { model } }), undefined, `${name} is used up for ${model}`);
    assert.equal(await next([usedUp], { request: { model: "claude-sonnet-5" } }), "usedup", `${name} says nothing of Sonnet`);
  }
});
