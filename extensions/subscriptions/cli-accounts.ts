// Accounts that Pi has no sign-in for, read through a command-line tool that is signed in on the server's machine. The tool
// makes the request itself, so its token never gets here.
import { execFile, spawn } from "node:child_process";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import { bool, map, nul, num, obj, opt, type Static, str, union } from "@earendil-works/pi-roam/v1";
import type { ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { checkValue, fetchGitHubCopilotSubscriptionUsage } from "./adapters.ts";
import type { SubscriptionAccount, SubscriptionUsage, UsageWindow } from "./contract.ts";
import type { ResolvedSubscriptionAccount } from "./service.ts";
import { SubscriptionUsageError } from "./window-math.ts";

const TIMEOUT_MS = 10_000;
const MAX_BYTES = 1024 * 1024;

const CLI_ACCOUNTS = [
  { providerId: "cli:github-copilot" as ProviderId, provider: "github-copilot", accountName: "GitHub Copilot", token: "", readUsage: readCopilot },
  { providerId: "cli:openai-codex" as ProviderId, provider: "openai-codex", accountName: "OpenAI Codex", token: "", readUsage: readCodex },
] as const satisfies readonly ResolvedSubscriptionAccount[];

/** Adds an account of each tool whose provider has none in Pi. */
export function addCliAccounts(accounts: readonly ResolvedSubscriptionAccount[], filter?: ProviderId): ResolvedSubscriptionAccount[] {
  const missing = CLI_ACCOUNTS.filter(
    ({ providerId, provider }) => (filter === undefined || filter === providerId) && !accounts.some((account) => account.provider === provider),
  );
  return [...accounts, ...missing];
}

/** Leaves out tools that are missing or signed out, and a ChatGPT sign-in that only has a link where Codex has the numbers. */
export function withoutEmptyAccounts(accounts: readonly SubscriptionAccount[]): SubscriptionAccount[] {
  const read = accounts.filter(({ providerId, usage }) => usage !== null || !CLI_ACCOUNTS.some((each) => each.providerId === providerId));
  const codex = read.some(({ provider, usage }) => provider === "openai-codex" && usage !== null);
  return read.filter(({ provider, error }) => !(codex && provider === "openai" && error === null));
}

/** The environment with the usual folders of these tools: a server started from the Dock doesn't have them. */
function environment(): NodeJS.ProcessEnv {
  const folders = [process.env.PATH ?? "", join(homedir(), ".local/bin"), "/opt/homebrew/bin", "/usr/local/bin"];
  return { ...process.env, PATH: folders.filter(Boolean).join(delimiter) };
}

function readCopilot(): Promise<SubscriptionUsage> {
  return fetchGitHubCopilotSubscriptionUsage(
    "",
    () =>
      new Promise((resolve, reject) => {
        const args = ["api", "--hostname", "github.com", "copilot_internal/user"];
        execFile("gh", args, { env: environment(), timeout: TIMEOUT_MS, maxBuffer: MAX_BYTES }, (error, stdout) =>
          error ? reject(error) : resolve(new Response(stdout)),
        );
      }),
  );
}

const codexWindow = opt(
  union([obj({ usedPercent: num({ min: 0 }), windowDurationMins: opt(union([num(), nul()])), resetsAt: opt(union([num(), nul()])) }), nul()]),
);
const codexLimits = { limitName: opt(union([str(), nul()])), primary: codexWindow, secondary: codexWindow };
const codexAnswer = obj({
  rateLimits: obj({
    ...codexLimits,
    planType: opt(union([str(), nul()])),
    credits: opt(union([obj({ hasCredits: bool(), unlimited: bool(), balance: opt(union([str(), nul()])) }), nul()])),
  }),
  rateLimitsByLimitId: opt(union([map(obj(codexLimits)), nul()])),
});

async function readCodex(): Promise<SubscriptionUsage> {
  const answer = await askCodex().catch(() => {
    throw new SubscriptionUsageError("Couldn't read your Codex limits. Run codex login on the machine Pi Roam runs on.");
  });
  if (checkValue(codexAnswer, answer) !== undefined) throw new SubscriptionUsageError("Codex sent usage data that Loom can't read. Try again later.");
  return codexUsage(answer as Static<typeof codexAnswer>);
}

function codexUsage({ rateLimits, rateLimitsByLimitId }: Static<typeof codexAnswer>): SubscriptionUsage {
  const windows = Object.entries(rateLimitsByLimitId ?? { codex: rateLimits }).flatMap(([id, limits]) =>
    (["primary", "secondary"] as const).flatMap((kind): UsageWindow[] => {
      const window = limits[kind];
      if (!window) return [];
      return [
        {
          limitName: limits.limitName ?? (id === "codex" ? "Codex" : id),
          meteredFeature: id === "codex" ? null : id,
          kind,
          usedPercent: window.usedPercent,
          durationSeconds: window.windowDurationMins == null ? null : window.windowDurationMins * 60,
          resetsAt: window.resetsAt == null ? null : new Date(window.resetsAt * 1000).toISOString(),
        },
      ];
    }),
  );
  const { credits, planType } = rateLimits;
  return {
    plan: planType ?? null,
    checkedAt: new Date().toISOString(),
    allowed: null,
    limitReached: null,
    windows,
    ...(credits?.hasCredits ? { credits: { unlimited: credits.unlimited, balance: credits.balance == null ? null : Number(credits.balance).toFixed(2) } } : {}),
  };
}

/** Asks Codex's app server for the account's limits: one JSON message a line, both ways. */
function askCodex(): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const codex = spawn("codex", ["app-server"], { env: environment(), stdio: ["pipe", "pipe", "ignore"], timeout: TIMEOUT_MS });
    const send = (message: object) => codex.stdin.write(`${JSON.stringify(message)}\n`);
    let unread = "";
    codex.on("error", reject);
    codex.on("close", () => reject(new Error("Codex stopped without an answer")));
    codex.stdin.on("error", reject);
    codex.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      const lines = (unread + chunk).split("\n");
      unread = lines.pop() ?? "";
      for (const line of lines) {
        const message = parsed(line);
        if (message?.id === 1) {
          send({ method: "initialized" });
          send({ id: 2, method: "account/rateLimits/read" });
        }
        if (message?.id !== 2) continue;
        if (message.result === undefined) reject(new Error("Codex refused to read its limits"));
        else resolve(message.result);
        codex.kill();
      }
      if (unread.length > MAX_BYTES) codex.kill();
    });
    send({ id: 1, method: "initialize", params: { clientInfo: { name: "loom", title: "Loom", version: "1" } } });
  });
}

function parsed(line: string): { readonly id?: unknown; readonly result?: unknown } | undefined {
  try {
    return JSON.parse(line);
  } catch {
    return undefined;
  }
}
