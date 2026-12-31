import assert from "node:assert/strict";
import { it } from "node:test";
import type { ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { leadOf, withDistinctNames } from "../account-groups.ts";
import type { SubscriptionAccount } from "../contract.ts";
import { createOwnerAccounts } from "../owner-accounts.ts";
import { createSubscriptionService } from "../service.ts";
import { providers } from "./stand-in-providers.ts";

function account(id: string, more: Partial<SubscriptionAccount> = {}): SubscriptionAccount {
  return { providerId: id as ProviderId, accountName: "Anthropic", provider: "anthropic", usage: null, stale: false, error: null, ...more };
}

it("names accounts by what a person called them, else by email, else by number", () => {
  const names = (...accounts: SubscriptionAccount[]) => withDistinctNames(accounts).map(({ accountName }) => accountName);
  assert.deepEqual(names(account("a", { email: "a@x.test" })), ["Anthropic"], "one account needs no telling apart");
  assert.deepEqual(names(account("a", { email: "a@x.test" }), account("b", { email: "b@x.test" })), ["a@x.test", "b@x.test"]);
  assert.deepEqual(names(account("a", { accountName: "Work", email: "a@x.test" }), account("b", { accountName: "Home" })), ["Work", "Home"]);
  assert.deepEqual(names(account("a"), account("b")), ["Anthropic (1)", "Anthropic (2)"]);
  assert.deepEqual(names(account("a", { email: "a@x.test" }), account("b", { email: "a@x.test" })), ["a@x.test (1)", "a@x.test (2)"]);
});

it("shows the chat's account on the mark, else the fullest", () => {
  const using = (id: string, usedPercent: number) =>
    account(id, {
      usage: {
        plan: null,
        checkedAt: "",
        allowed: null,
        limitReached: null,
        windows: [{ limitName: "Claude", meteredFeature: null, kind: "primary", usedPercent, durationSeconds: null, resetsAt: null }],
      },
    });
  const group = [using("a", 5), using("b", 80)];
  assert.equal(leadOf(group, undefined)?.providerId, "b");
  assert.equal(leadOf(group, "a" as ProviderId)?.providerId, "a");
});

it("asks for a Claude email once a token, reads a Codex one from its token, and goes on without either", async () => {
  const codexToken = `x.${Buffer.from(JSON.stringify({ "https://api.openai.com/profile": { email: "codex@x.test" } })).toString("base64url")}.x`;
  const asked: (string | null)[] = [];
  let at = 0;
  const signedIn = new Map([
    ["a", "anthropic"],
    ["b", "anthropic"],
    ["c", "openai-codex"],
    ["d", "openai-codex"],
  ]);
  const { owner, plugins } = providers(signedIn, { a: "good", b: "busy", c: codexToken, d: "x.e30.x" });
  const accounts = createOwnerAccounts(createSubscriptionService({ fetcher: async () => new Response("", { status: 500 }) }), {
    fetcher: async (url, init) => {
      assert.equal(url, "https://api.anthropic.com/api/oauth/profile");
      const token = new Headers(init.headers).get("Authorization");
      asked.push(token);
      return token === "Bearer good" ? Response.json({ account: { email: "claude@x.test" } }) : new Response("", { status: 429 });
    },
    now: () => at,
  });
  const read = async () => {
    const all = await accounts(owner, plugins());
    return [...signedIn.keys()].map((id) => all.find(({ providerId }) => providerId === id)?.email);
  };
  assert.deepEqual(await read(), ["claude@x.test", undefined, "codex@x.test", undefined]);
  await read();
  assert.deepEqual(asked, ["Bearer good", "Bearer busy"]);
  at = 6 * 60_000;
  await read();
  assert.deepEqual(asked, ["Bearer good", "Bearer busy", "Bearer busy"]);
});
