import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import type { ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { addCliAccounts, withoutEmptyAccounts } from "../cli-accounts.ts";
import type { SubscriptionAccount } from "../contract.ts";
import { createSubscriptionService, type ResolvedSubscriptionAccount } from "../service.ts";

const { PATH } = process.env;
let folder: string;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "subscriptions-cli-"));
  process.env.PATH = [folder, PATH].join(delimiter);
});
afterEach(() => {
  process.env.PATH = PATH;
  rmSync(folder, { recursive: true, force: true });
});

/** Puts a stand-in for the tool `name` before the real one. */
function tool(name: string, script: string): void {
  const file = join(folder, name);
  writeFileSync(file, `#!${process.execPath}\n${script}`);
  chmodSync(file, 0o755);
}

const chatGPT: ResolvedSubscriptionAccount = { providerId: "openai" as ProviderId, accountName: "OpenAI", provider: "openai", status: "signedIn" };

async function read(accounts: readonly ResolvedSubscriptionAccount[] = []): Promise<SubscriptionAccount[]> {
  return withoutEmptyAccounts(await createSubscriptionService({ listAccounts: async () => addCliAccounts(accounts) })());
}

const copilotAnswer = {
  copilot_plan: "individual",
  access_type_sku: "free_limited_copilot",
  quota_reset_date_utc: "2027-01-01T00:00:00.000Z",
  quota_snapshots: { chat: { entitlement: 200, percent_remaining: 75, quota_remaining: 150, unlimited: false } },
};
const codexAnswer = {
  rateLimits: {
    primary: { usedPercent: 99, windowDurationMins: 300, resetsAt: 1798583386 },
    secondary: { usedPercent: 17, windowDurationMins: 10080, resetsAt: 1799136987 },
    credits: { hasCredits: true, unlimited: false, balance: "12.3456" },
    planType: "plus",
  },
};
const codexThatAnswers = (reply: object) => `
require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
  const { id, method } = JSON.parse(line);
  if (method === "initialize") console.log(JSON.stringify({ id, result: {} }));
  if (method === "account/rateLimits/read") console.log(JSON.stringify({ method: "skills/changed" }) + "\\n" + JSON.stringify({ id, ...${JSON.stringify(reply)} }));
});`;

it("reads Copilot and Codex through their own tools, in place of a ChatGPT sign-in without numbers", async () => {
  tool("gh", `if (process.argv.includes("copilot_internal/user")) console.log(${JSON.stringify(JSON.stringify(copilotAnswer))});`);
  tool("codex", codexThatAnswers({ result: codexAnswer }));
  const accounts = await read([chatGPT]);
  assert.deepEqual(
    accounts.map(({ provider, usage }) => [provider, usage?.windows.map(({ usedPercent, durationSeconds }) => [usedPercent, durationSeconds])]),
    [
      ["github-copilot", [[25, 2_678_400]]],
      [
        "openai-codex",
        [
          [99, 18_000],
          [17, 604_800],
        ],
      ],
    ],
  );
  assert.equal(accounts[1]?.usage?.credits?.balance, "12.35");
});

it("shows nothing of a tool that is signed out, and keeps the ChatGPT sign-in", async () => {
  tool("gh", "process.exit(4);");
  tool("codex", codexThatAnswers({ error: { code: -32600, message: "not signed in" } }));
  assert.deepEqual(
    (await read([chatGPT])).map(({ provider }) => provider),
    ["openai"],
  );
});

it("leaves a provider that is signed in to Pi to Pi", () => {
  const own: ResolvedSubscriptionAccount = { providerId: "own" as ProviderId, accountName: "Work", provider: "github-copilot", token: "own" };
  assert.deepEqual(
    addCliAccounts([own]).map(({ accountName }) => accountName),
    ["Work", "OpenAI Codex"],
  );
  assert.deepEqual(addCliAccounts([], "other" as ProviderId), []);
});
