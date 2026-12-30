import assert from "node:assert/strict";
import { it } from "node:test";
import type { ProviderId } from "@earendil-works/pi-roam/v1/providers";
import type { SubscriptionAccount, UsageWindow } from "../contract.ts";
import { accountsAtNoExtraCost, isLimitRefusal } from "../next-account.ts";
import { EXTRA_USAGE_OFF, EXTRA_USAGE_ON } from "../window-math.ts";

const NONE: ReadonlySet<string> = new Set();
const AT = { from: "full", model: "claude-opus-5", refused: NONE };

function limit(usedPercent: number, feature?: string): UsageWindow {
  return {
    limitName: feature ?? "Claude",
    meteredFeature: feature?.toLowerCase() ?? null,
    kind: "primary",
    usedPercent,
    durationSeconds: 18_000,
    resetsAt: null,
  };
}

function claude(name: string, windows: UsageWindow[] | null, more: Partial<SubscriptionAccount> = {}) {
  const usage = { plan: null, checkedAt: "", allowed: null, limitReached: null, details: [EXTRA_USAGE_OFF] };
  const account: SubscriptionAccount = {
    providerId: name as ProviderId,
    accountName: name,
    provider: "anthropic",
    usage: windows && { ...usage, windows },
    stale: false,
    error: null,
    ...more,
  };
  return account;
}

const full = claude("full", [limit(100)]);

it("tells an account's limit from an overloaded service", () => {
  assert.ok(isLimitRefusal('429 {"type":"error","error":{"type":"rate_limit_error","message":"…"}}'));
  assert.ok(!isLimitRefusal('529 {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}'));
  assert.ok(!isLimitRefusal("Request req_4291 failed"));
  assert.ok(!isLimitRefusal(undefined));
});

it("moves to the emptiest account first", () => {
  const half = claude("half", [limit(50)]);
  const fresh = claude("fresh", [limit(5)]);
  assert.deepEqual(accountsAtNoExtraCost([full, half, fresh], AT), ["fresh", "half"]);
});

it("never moves to an account unless Anthropic now says that it can't cost extra", () => {
  const room = claude("room", [limit(1)]);
  const saying = (details?: { label: string; value: string }[]) => ({ ...room, usage: room.usage && { ...room.usage, details } });
  assert.deepEqual(accountsAtNoExtraCost([full, saying([EXTRA_USAGE_OFF])], AT), ["room"]);
  assert.deepEqual(accountsAtNoExtraCost([full, saying([EXTRA_USAGE_ON])], AT), []);
  assert.deepEqual(accountsAtNoExtraCost([full, saying(undefined)], AT), []);
  assert.deepEqual(accountsAtNoExtraCost([full, { ...room, stale: true }], AT), []);
  assert.deepEqual(accountsAtNoExtraCost([full, claude("unread", null)], AT), []);
});

it("passes over full and refused accounts, and leaves other providers alone", () => {
  const other = claude("other", [limit(10)]);
  assert.deepEqual(accountsAtNoExtraCost([full, claude("alsofull", [limit(100)])], AT), []);
  assert.deepEqual(accountsAtNoExtraCost([full, other], { ...AT, refused: new Set(["other"]) }), []);
  assert.deepEqual(accountsAtNoExtraCost([{ ...full, provider: "openai-codex" }, other], AT), []);
  assert.deepEqual(accountsAtNoExtraCost([other], { ...AT, from: "gone" }), []);
});

it("counts another model's limit only for that model", () => {
  const opusFull = claude("opusfull", [limit(10), limit(100, "Opus")]);
  assert.deepEqual(accountsAtNoExtraCost([full, opusFull], AT), []);
  assert.deepEqual(accountsAtNoExtraCost([full, opusFull], { ...AT, model: "claude-sonnet-5" }), ["opusfull"]);
});
