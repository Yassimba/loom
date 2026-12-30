import assert from "node:assert/strict";
import { it } from "node:test";
import type { SubscriptionAccount, UsageWindow } from "../contract.ts";
import { accountFacts, allowanceFacts, duration, fullest, limitsOf, limitView, planName } from "../limits.ts";

const NOW = Date.parse("2026-01-01T12:00:00Z");
const HOUR = 3600;

function limit(usedPercent: number, hoursLeft: number, more: Partial<UsageWindow> = {}): UsageWindow {
  return {
    limitName: "Claude",
    meteredFeature: null,
    wholePlan: true,
    kind: "primary",
    usedPercent,
    durationSeconds: 5 * HOUR,
    resetsAt: new Date(NOW + hoursLeft * HOUR * 1000).toISOString(),
    ...more,
  };
}

it("says when a limit runs out before it starts over", () => {
  const view = limitView(limit(75, 2.5), NOW);
  assert.deepEqual(
    { label: view.label, resets: view.resets, forecast: view.forecast, tone: view.tone },
    { label: "5-hour limit", resets: "resets in 2h 30m", forecast: "At this pace, runs out in 50m", tone: "warning" },
  );
});

it("keeps its colour for a limit that is at least half used", () => {
  assert.equal(limitView(limit(4, 4.9), NOW).tone, "neutral");
  assert.equal(limitView(limit(60, 1), NOW).tone, "neutral");
  assert.equal(limitView(limit(60, 1), NOW).forecast, undefined);
  assert.equal(limitView(limit(60, -1), NOW).forecast, undefined, "it should have started over by now");
  assert.equal(limitView(limit(60, 6), NOW).forecast, undefined, "it has yet to start");
});

it("tells a reached limit, and one that says nothing of its time", () => {
  assert.equal(limitView(limit(100, 1), NOW).tone, "reached");
  const quiet = limitView(limit(20, 1, { resetsAt: null, durationSeconds: null }), NOW);
  assert.deepEqual([quiet.label, quiet.resets, quiet.forecast], ["Claude", "", undefined]);
});

it("finds the limit nearest its end", () => {
  const full = limit(80, 1);
  assert.equal(fullest([limit(30, 1), full, limit(5, 1)]), full);
  assert.equal(fullest([]), undefined);
});

it("names a limit by its length, or by what tells it from the others", () => {
  const month = { durationSeconds: 30 * 24 * HOUR };
  const labels = (...limits: UsageWindow[]) => limits.map((each) => limitView(each, NOW, limits).label);
  assert.deepEqual(labels(limit(1, 1), limit(1, 1, month), limit(1, 1, { limitName: "Fable", wholePlan: false })), ["5-hour limit", "Monthly limit", "Fable"]);
  assert.deepEqual(labels(limit(1, 1), limit(1, 1, { limitName: "Fable", meteredFeature: "fable", wholePlan: false })), ["5-hour limit", "Fable only"]);
  assert.deepEqual(labels(limit(1, 1, { limitName: "Spark", wholePlan: false }), limit(1, 1, { limitName: "Spark", wholePlan: false, ...month })), [
    "Spark, 5-hour limit",
    "Spark, monthly limit",
  ]);
});

it("rounds long times, and writes a plan as people know it", () => {
  assert.deepEqual(
    [1.5, 19.9, 26, 114].map((hours) => duration(hours * HOUR)),
    ["1h 30m", "19h", "1d", "5d"],
  );
  assert.deepEqual(["individual_pro", "plus"].map(planName), ["Pro", "Plus"]);
});

it("tells what is left, and nothing that is zero or said twice", () => {
  const allowance = {
    sourceQuotaId: null,
    unit: "requests",
    selected: false,
    remainingPercentSource: "reported",
    unlimited: false,
    overageCount: 0,
    overagePermitted: false,
    creditsUsed: 0,
    resetsAt: null,
  } as const;
  const account = {
    provider: "openrouter",
    usage: {
      windows: [limit(72, 1, { meteredFeature: "premium" })],
      credits: { unlimited: false, balance: "62264.45353" },
      resets: { available: 0 },
      balance: { currency: "USD", available: 84.2, monthSpend: 15.8 },
      extraUsage: false,
      details: [{ label: "Spent this month", value: "$15.80" }],
      allowances: [
        { ...allowance, quotaId: "premium", label: "Premium requests", entitlement: 300, remaining: 84, remainingPercent: 28 },
        { ...allowance, quotaId: "completions", label: "Code completions", entitlement: 2000, remaining: 1450, remainingPercent: 72.5 },
        { ...allowance, quotaId: "none", label: "None", entitlement: 0, remaining: 0, remainingPercent: 0 },
      ],
    },
  } as unknown as SubscriptionAccount;
  assert.deepEqual(accountFacts(account), [
    ["Credits left", "62,264.45"],
    ["Credit left", "$84.20"],
    ["Spent this month", "$15.80"],
  ]);
  assert.deepEqual(accountFacts({ ...account, usage: { windows: [], extraUsage: true } } as unknown as SubscriptionAccount), [
    ["Extra usage", "On, can cost extra"],
  ]);
  assert.deepEqual(allowanceFacts(account), [["Code completions", "1,450 of 2,000 left"]]);
});

it("shows the same limits for each account of a group", () => {
  const having = (fable: number) =>
    ({
      usage: { windows: [limit(0, 1), limit(fable, 1, { limitName: "Fable", meteredFeature: "fable", wholePlan: false })] },
    }) as unknown as SubscriptionAccount;
  const [idle, busy] = [having(0), having(8)];
  assert.equal(limitsOf(idle).shown.length, 1);
  assert.equal(limitsOf(idle, [idle, busy]).shown.length, 2);
});
