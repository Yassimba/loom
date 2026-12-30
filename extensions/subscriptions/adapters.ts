// Upstream subscription and credit usage adapters (see `KINTSUGI-LICENSE.txt`),
// validated with Pi Roam's built-in `@earendil-works/pi-roam/v1` schemas.

import {
  arr,
  bool,
  int,
  lit,
  map,
  nul,
  num,
  obj,
  opt,
  checkValue as rawCheckValue,
  type Schema,
  type Static,
  str,
  union,
  unknown,
} from "@earendil-works/pi-roam/v1";
import type { ReportedAllowance, SubscriptionUsage, UsageWindow } from "./contract.ts";

/** Expected provider or authentication failures safe to surface in the Subscriptions UI. */
export class SubscriptionUsageError extends Error {
  readonly retryAfterSeconds: number | null;
  /** The provider's HTTP status, when it answered with a refusal. */
  readonly status: number | null;
  constructor(message: string, retryAfterSeconds: number | null = null, status: number | null = null) {
    super(message);
    this.retryAfterSeconds = retryAfterSeconds;
    this.status = status;
  }
}

/** Parses external ISO-8601 reset timestamps without local-time or rolled-calendar guesses. */
function parseSubscriptionUsageDate(value: string | undefined | null, invalidMessage: string): Date | null {
  if (value == null) return null;
  if (!/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2}))?$/.test(value)) {
    throw new SubscriptionUsageError(invalidMessage);
  }
  const calendarDate = value.slice(0, 10);
  const day = new Date(`${calendarDate}T00:00:00Z`);
  if (!Number.isFinite(day.getTime()) || day.toISOString().slice(0, 10) !== calendarDate) {
    throw new SubscriptionUsageError(invalidMessage);
  }
  const reset = new Date(value);
  if (!Number.isFinite(reset.getTime())) throw new SubscriptionUsageError(invalidMessage);
  return reset;
}

/** Infers the preceding calendar-month length for monthly resets without an explicit start timestamp. */
function monthlyDurationSeconds(reset: Date | null): number | null {
  if (!reset) return null;
  const start = new Date(reset);
  start.setUTCDate(1);
  start.setUTCMonth(start.getUTCMonth() - 1);
  const lastDay = new Date(start);
  lastDay.setUTCMonth(lastDay.getUTCMonth() + 1, 0);
  start.setUTCDate(Math.min(reset.getUTCDate(), lastDay.getUTCDate()));
  return (reset.getTime() - start.getTime()) / 1000;
}

const openSchemaCache = new WeakMap<object, Schema<unknown>>();

function toOpenSchema<T>(s: T): T {
  if (s === null || typeof s !== "object") return s;
  if (Array.isArray(s)) return s.map(toOpenSchema) as unknown as T;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(s as Record<string, unknown>)) {
    if (k === "additionalProperties" && v === false) continue;
    out[k] = toOpenSchema(v);
  }
  return out as T;
}

/** Validates external API payloads against `schema` while ignoring extra undocumented vendor fields. */
export function checkValue<T>(schema: Schema<T>, value: unknown): string | undefined {
  let opened = openSchemaCache.get(schema as unknown as object);
  if (opened === undefined) {
    opened = toOpenSchema(schema as Schema<unknown>);
    openSchemaCache.set(schema as unknown as object, opened);
  }
  return rawCheckValue(opened, value);
}

export type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

const MAX_USAGE_BYTES = 256 * 1024;

interface SubscriptionUsageMessages {
  readonly unreachable: string;
  readonly rejected: string;
  readonly unavailable: (status: number) => string;
  readonly invalid: string;
  readonly unrecognized: string;
}

function subscriptionUsageMessages(provider: string, reconnect = provider): SubscriptionUsageMessages {
  return {
    unreachable: `Couldn't reach ${provider}. Check your internet connection, then refresh.`,
    rejected: `Your ${reconnect} sign-in no longer works. Sign in again under Global.`,
    unavailable: (status) => `${provider} can't show your usage right now (error ${status}). Try again later.`,
    invalid: `${provider} sent usage data that Loom can't read. Try again later.`,
    unrecognized: `${provider} sent usage data that Loom can't read. Try again later.`,
  };
}

/** Wraps `fetcher` with a strict `256 KiB` response body cap. */
export function boundedUsageFetcher(fetcher: Fetcher): Fetcher {
  return async (url, init) => {
    const response = await fetcher(url, init);
    if (!response.ok || !response.body) {
      await response.body?.cancel();
      return response;
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let size = 0;
    let body = "";
    try {
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        size += chunk.value.byteLength;
        if (size > MAX_USAGE_BYTES) {
          await reader.cancel();
          throw new Error("Allowance response too large");
        }
        body += decoder.decode(chunk.value, { stream: true });
      }
      return new Response(body + decoder.decode(), { status: response.status, headers: response.headers });
    } finally {
      reader.releaseLock();
    }
  };
}

function usageRetryAfter(response: Response): number | null {
  const value = response.headers.get("Retry-After")?.trim();
  if (!value) return null;
  const seconds = /^\d+$/.test(value) ? Number(value) : Math.ceil((Date.parse(value) - Date.now()) / 1000);
  return Number.isFinite(seconds) ? Math.min(7 * 86400, Math.max(0, seconds)) : null;
}

async function requestSubscriptionUsage(url: string, init: RequestInit, unreachable: string, fetcher: Fetcher): Promise<Response> {
  try {
    return await fetcher(url, { ...init, signal: AbortSignal.timeout(10_000), redirect: "error" });
  } catch {
    throw new SubscriptionUsageError(unreachable);
  }
}

async function readSubscriptionUsageJson<S extends Schema<unknown>>(
  response: Response,
  schema: S,
  msgs: Pick<SubscriptionUsageMessages, "invalid" | "unrecognized">,
): Promise<Static<S>> {
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new SubscriptionUsageError(msgs.invalid);
  }
  if (checkValue(schema, payload) !== undefined) throw new SubscriptionUsageError(msgs.unrecognized);
  return payload as Static<S>;
}

async function fetchSubscriptionUsageJson<S extends Schema<unknown>>(
  url: string,
  init: RequestInit,
  schema: S,
  msgs: SubscriptionUsageMessages,
  fetcher: Fetcher,
): Promise<Static<S>> {
  const response = await requestSubscriptionUsage(url, init, msgs.unreachable, fetcher);
  if (response.status === 401) throw new SubscriptionUsageError(msgs.rejected);
  if (!response.ok) throw new SubscriptionUsageError(msgs.unavailable(response.status), usageRetryAfter(response), response.status);
  return readSubscriptionUsageJson(response, schema, msgs);
}

// ---------------------------------------------------------------------------
// 1. Anthropic (`https://api.anthropic.com/api/oauth/usage`)
// ---------------------------------------------------------------------------

const anthropicWindowSchema = obj({
  utilization: opt(union([num({ min: 0 }), nul()])),
  resets_at: opt(union([str(), nul()])),
});

const anthropicScopedSchema = obj({
  kind: lit("weekly_scoped"),
  group: lit("weekly"),
  percent: num({ min: 0 }),
  resets_at: opt(union([str(), nul()])),
  scope: obj({
    model: obj({
      id: opt(union([str(), nul()])),
      display_name: str({ min: 1 }),
    }),
  }),
});

const UNIT_SECONDS = new Map<string, number>([
  ["hour", 3600],
  ["day", 86400],
]);
const FEATURE_NAMES = new Map<string, string>([
  ["oi", "Fable"],
  ["overage_included", "Fable"],
  ["opus", "Opus"],
  ["sonnet", "Sonnet"],
]);
const NUMBER_WORDS = new Map<string, number>(["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"].map((w, i) => [w, i + 1]));

export async function fetchAnthropicSubscriptionUsage(accessToken: string, fetcher: Fetcher = fetch): Promise<SubscriptionUsage> {
  const unrecognizedMsg = "Anthropic sent usage data that Loom can't read. Try again later.";
  const response = await requestSubscriptionUsage(
    "https://api.anthropic.com/api/oauth/usage",
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "anthropic-beta": "oauth-2025-04-20",
        Accept: "application/json",
      },
    },
    "Couldn't reach Anthropic. Check your internet connection, then refresh.",
    fetcher,
  );
  if (response.status === 401) {
    throw new SubscriptionUsageError("Your Anthropic sign-in no longer works. Sign in again under Global.");
  }
  if (response.status === 403) {
    throw new SubscriptionUsageError("This Anthropic sign-in can't show usage. Sign in again under Global, with your Claude plan.");
  }
  if (!response.ok) {
    throw new SubscriptionUsageError(`Anthropic can't show your usage right now (error ${response.status}). Try again later.`, usageRetryAfter(response));
  }
  const payload = await readSubscriptionUsageJson(response, map(unknown()), {
    invalid: "Anthropic sent usage data that Loom can't read. Try again later.",
    unrecognized: unrecognizedMsg,
  });
  const resetTime = (val: string | null | undefined) => parseSubscriptionUsageDate(val, unrecognizedMsg)?.toISOString() ?? null;

  const named = Object.entries(payload).flatMap(([key, raw]) => {
    const m = /^([a-z]+)_(hour|day)(?:_(.+))?$/.exec(key);
    const count = m ? NUMBER_WORDS.get(m[1]!) : undefined;
    if (!count || raw === null) return [];
    if (checkValue(anthropicWindowSchema, raw) !== undefined) throw new SubscriptionUsageError(unrecognizedMsg);
    const w = raw as Static<typeof anthropicWindowSchema>;
    if (w.utilization == null) return [];
    return [
      {
        count,
        unit: m![2]!,
        feature: m![3],
        label: undefined as string | undefined,
        usedPercent: w.utilization,
        resetsAt: resetTime(w.resets_at),
      },
    ];
  });

  const scoped = (Array.isArray(payload.limits) ? payload.limits : []).flatMap((item) => {
    if (checkValue(anthropicScopedSchema, item) !== undefined) return [];
    const limit = item as Static<typeof anthropicScopedSchema>;
    const label = limit.scope.model.display_name.trim();
    const feature = label
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, "_")
      .replace(/^_|_$/g, "");
    const modelId = (limit.scope.model.id ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "_");
    if (!feature || feature === "all_models" || modelId === "all_models" || modelId.endsWith("_all_models")) return [];
    let reset: Date | null;
    try {
      reset = parseSubscriptionUsageDate(limit.resets_at, unrecognizedMsg);
    } catch (err) {
      if (err instanceof SubscriptionUsageError) return [];
      throw err;
    }
    return [
      {
        count: 7,
        unit: "day",
        feature,
        label,
        usedPercent: limit.percent,
        resetsAt: reset?.toISOString() ?? null,
      },
    ];
  });

  const combined = [...named, ...scoped].map((w) => ({
    limitName: w.label ?? (w.feature ? (FEATURE_NAMES.get(w.feature) ?? w.feature.replaceAll("_", " ").replace(/^./, (ch) => ch.toUpperCase())) : "Claude"),
    meteredFeature: w.feature ?? null,
    ...(w.feature === undefined ? { wholePlan: true } : {}),
    usedPercent: w.usedPercent,
    durationSeconds: w.count * UNIT_SECONDS.get(w.unit)!,
    resetsAt: w.resetsAt,
    ...(w.feature !== undefined && w.usedPercent >= 100 ? { limitReached: true as const } : {}),
  }));
  const shortest = Math.min(...combined.map((w) => w.durationSeconds));
  const typedWindows: UsageWindow[] = combined.map((w) => ({
    ...w,
    kind: w.durationSeconds === shortest ? "primary" : "secondary",
  }));

  const keyOf = (w: UsageWindow) => `${w.durationSeconds} ${w.meteredFeature === null ? "" : w.limitName}`;
  const reached = new Map(typedWindows.filter((w) => w.limitReached).map((w) => [keyOf(w), w]));
  const seen = new Set<string>();
  const unique = typedWindows
    .filter((w) => {
      const k = keyOf(w);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .map((w) => {
      const ex = reached.get(keyOf(w));
      return ex ? { ...w, limitReached: true, resetsAt: w.resetsAt ?? ex.resetsAt } : w;
    });

  const extra = payload.extra_usage;
  const isExtraKnown = extra !== null && typeof extra === "object" && "is_enabled" in extra && typeof extra.is_enabled === "boolean";

  return {
    plan: null,
    checkedAt: new Date().toISOString(),
    allowed: null,
    limitReached: null,
    windows: unique,
    ...(isExtraKnown ? { extraUsage: extra.is_enabled === true } : {}),
  };
}

// ---------------------------------------------------------------------------
// 2. OpenAI Codex (`https://chatgpt.com/backend-api/wham/usage`)
// ---------------------------------------------------------------------------

const codexWindowSchema = obj({
  used_percent: num({ min: 0 }),
  limit_window_seconds: opt(union([int({ min: 0, max: 8_640_000_000_000 }), nul()])),
  reset_at: opt(union([int({ min: 0, max: 8_640_000_000_000 }), nul()])),
});

const codexAmountSchema = union([num(), str({ pattern: "^\\s*-?\\d+(?:\\.\\d+)?\\s*$" }), nul()]);

const codexIndividualLimitSchema = union([
  obj({
    limit: opt(codexAmountSchema),
    used: opt(codexAmountSchema),
    remaining_percent: opt(codexAmountSchema),
    remainingPercent: opt(codexAmountSchema),
    resets_at: opt(codexAmountSchema),
    reset_at: opt(codexAmountSchema),
    resetsAt: opt(codexAmountSchema),
  }),
  nul(),
]);

const codexLimitsSchema = obj({
  allowed: opt(bool()),
  limit_reached: opt(bool()),
  individual_limit: opt(codexIndividualLimitSchema),
  individualLimit: opt(codexIndividualLimitSchema),
  primary_window: opt(union([codexWindowSchema, nul()])),
  secondary_window: opt(union([codexWindowSchema, nul()])),
});

const codexSpendControlSchema = union([
  obj({
    individual_limit: opt(codexIndividualLimitSchema),
    individualLimit: opt(codexIndividualLimitSchema),
  }),
  nul(),
]);

const codexPayloadSchema = obj({
  plan_type: opt(union([str(), nul()])),
  credits: opt(union([obj({ unlimited: opt(bool()), balance: opt(codexAmountSchema) }), nul()])),
  individual_limit: opt(codexIndividualLimitSchema),
  individualLimit: opt(codexIndividualLimitSchema),
  spend_control: opt(codexSpendControlSchema),
  spendControl: opt(codexSpendControlSchema),
  rate_limit_reset_credits: opt(union([obj({ available_count: int({ min: 0 }) }), nul()])),
  chatpass: opt(unknown()),
  rate_limit: opt(union([codexLimitsSchema, nul()])),
  code_review_rate_limit: opt(unknown()),
  additional_rate_limits: opt(unknown()),
});

const codexAdditionalEntrySchema = obj({
  limit_name: opt(union([str(), nul()])),
  metered_feature: opt(union([str(), nul()])),
  rate_limit: opt(unknown()),
});

const codexAdditionalWindowsSchema = obj({
  primary_window: opt(unknown()),
  secondary_window: opt(unknown()),
});

function extractCodexAccountId(accessToken: string): string | undefined {
  const rawPart = accessToken.split(".")[1];
  if (!rawPart) throw new Error("missing jwt payload");
  const parsed = JSON.parse(Buffer.from(rawPart, "base64url").toString("utf8")) as Record<string, unknown>;
  const authClaim = parsed["https://api.openai.com/auth"];
  if (authClaim !== null && typeof authClaim === "object") {
    const id = (authClaim as Record<string, unknown>).chatgpt_account_id;
    if (typeof id === "string" && id.length > 0) return id;
  }
  return undefined;
}

function codexAmount(value: Static<typeof codexAmountSchema> | undefined): number | undefined {
  if (value === null || value === undefined) return undefined;
  const n = Number(value);
  if (!Number.isFinite(n)) throw new SubscriptionUsageError("OpenAI sent usage data that Loom can't read. Try again later.");
  return n;
}

function normalizeCodexWindow(
  w: Static<typeof codexWindowSchema>,
  limitName: string,
  meteredFeature: string | null,
  kind: "primary" | "secondary",
): UsageWindow {
  return {
    limitName,
    meteredFeature,
    ...(limitName === "Codex" ? { wholePlan: true } : {}),
    kind,
    usedPercent: w.used_percent,
    durationSeconds: w.limit_window_seconds || null,
    resetsAt: w.reset_at ? new Date(w.reset_at * 1000).toISOString() : null,
  };
}

function collectCodexWindows(
  raw: Static<typeof codexAdditionalWindowsSchema> | null | undefined,
  limitName: string,
  meteredFeature: string | null,
): UsageWindow[] {
  if (!raw) return [];
  return (["primary", "secondary"] as const).flatMap((kind) => {
    const candidate = raw[`${kind}_window`];
    return checkValue(codexWindowSchema, candidate) === undefined
      ? [normalizeCodexWindow(candidate as Static<typeof codexWindowSchema>, limitName, meteredFeature, kind)]
      : [];
  });
}

function codexCreditLimitWindow(limit: Static<typeof codexIndividualLimitSchema> | undefined): UsageWindow[] {
  const cap = codexAmount(limit?.limit);
  if (!limit || cap === undefined || cap <= 0) return [];
  const used = codexAmount(limit.used);
  const remaining = codexAmount(limit.remaining_percent ?? limit.remainingPercent);
  const usedPercent = remaining !== undefined ? 100 - remaining : used !== undefined ? (used / cap) * 100 : undefined;
  if (usedPercent === undefined) return [];
  if (!Number.isFinite(usedPercent) || (used !== undefined && used < 0)) {
    throw new SubscriptionUsageError("OpenAI sent usage data that Loom can't read. Try again later.");
  }
  const resetSeconds = codexAmount(limit.resets_at ?? limit.reset_at ?? limit.resetsAt);
  if (resetSeconds !== undefined && (!Number.isFinite(resetSeconds) || resetSeconds < 0 || resetSeconds > 8_640_000_000_000)) {
    throw new SubscriptionUsageError("OpenAI sent usage data that Loom can't read. Try again later.");
  }
  const reset = resetSeconds === undefined || resetSeconds <= 0 ? null : new Date(Math.floor(resetSeconds) * 1000);
  return [
    {
      periodBasis: "calendar-month-estimate",
      limitName: "Monthly credits",
      meteredFeature: "credits",
      kind: "primary",
      usedPercent: Math.max(0, usedPercent),
      durationSeconds: monthlyDurationSeconds(reset),
      resetsAt: reset?.toISOString() ?? null,
    },
  ];
}

export async function fetchCodexSubscriptionUsage(accessToken: string, fetcher: Fetcher = fetch, storedAccountId?: string): Promise<SubscriptionUsage> {
  let claim: string | undefined;
  try {
    if (!storedAccountId || accessToken.split(".").length === 3) claim = extractCodexAccountId(accessToken);
  } catch {
    throw new SubscriptionUsageError("Your OpenAI Codex sign-in no longer works. Sign in again under Global.");
  }
  if (claim && storedAccountId && claim !== storedAccountId) {
    throw new SubscriptionUsageError("OpenAI Codex now uses another account. Sign in again under Global.");
  }
  const accountId = claim ?? storedAccountId;
  const headers = new Headers({ Authorization: `Bearer ${accessToken}`, Accept: "application/json" });
  if (accountId) headers.set("ChatGPT-Account-Id", accountId);
  const payload = await fetchSubscriptionUsageJson(
    "https://chatgpt.com/backend-api/wham/usage",
    { headers },
    codexPayloadSchema,
    subscriptionUsageMessages("OpenAI", "OpenAI Codex"),
    fetcher,
  );
  const knownKeys = [
    "plan_type",
    "rate_limit",
    "credits",
    "code_review_rate_limit",
    "additional_rate_limits",
    "individual_limit",
    "individualLimit",
    "spend_control",
    "spendControl",
    "chatpass",
    "rate_limit_reset_credits",
  ];
  if (!Object.keys(payload).some((k) => knownKeys.includes(k))) {
    throw new SubscriptionUsageError("OpenAI sent usage data that Loom can't read. Try again later.");
  }

  const limits = payload.rate_limit;
  const additional = (Array.isArray(payload.additional_rate_limits) ? payload.additional_rate_limits : []).flatMap((entry) => {
    if (
      checkValue(codexAdditionalEntrySchema, entry) !== undefined ||
      checkValue(codexAdditionalWindowsSchema, (entry as Static<typeof codexAdditionalEntrySchema>).rate_limit) !== undefined
    ) {
      return [];
    }
    const typed = entry as Static<typeof codexAdditionalEntrySchema>;
    return collectCodexWindows(
      typed.rate_limit as Static<typeof codexAdditionalWindowsSchema>,
      typed.limit_name ?? typed.metered_feature ?? "Additional allowance",
      typed.metered_feature ?? null,
    );
  });
  const review =
    checkValue(codexAdditionalWindowsSchema, payload.code_review_rate_limit) === undefined
      ? collectCodexWindows(payload.code_review_rate_limit as Static<typeof codexAdditionalWindowsSchema>, "Code review", "code_review")
      : [];
  const chatpassRaw = payload.chatpass !== null && typeof payload.chatpass === "object" ? (payload.chatpass as { windows?: unknown }).windows : undefined;
  const chatpass = Array.isArray(chatpassRaw)
    ? chatpassRaw
        .filter((w): w is Static<typeof codexWindowSchema> => checkValue(codexWindowSchema, w) === undefined)
        .map((w) => normalizeCodexWindow(w, "Chatpass", "chatpass", "primary"))
    : [];

  const spendControl = payload.spend_control ?? payload.spendControl;
  const windows = collectCodexWindows(limits, "Codex", null)
    .concat(review)
    .concat(additional)
    .concat(chatpass)
    .concat(
      codexCreditLimitWindow(
        payload.individual_limit ??
          payload.individualLimit ??
          limits?.individual_limit ??
          limits?.individualLimit ??
          spendControl?.individual_limit ??
          spendControl?.individualLimit,
      ),
    );

  const usage: SubscriptionUsage = {
    plan: payload.plan_type ?? null,
    checkedAt: new Date().toISOString(),
    allowed: limits?.allowed ?? null,
    limitReached: limits?.limit_reached ?? null,
    windows,
  };
  if (payload.credits) {
    codexAmount(payload.credits.balance);
    usage.credits = {
      unlimited: payload.credits.unlimited ?? false,
      balance: payload.credits.balance === null || payload.credits.balance === undefined ? null : String(payload.credits.balance).trim(),
    };
  }
  if (payload.rate_limit_reset_credits) {
    usage.resets = { available: payload.rate_limit_reset_credits.available_count };
  }
  return usage;
}

// ---------------------------------------------------------------------------
// 3. GitHub Copilot (`https://api.github.com/copilot_internal/user`)
// ---------------------------------------------------------------------------

const copilotCountSchema = union([num(), str({ pattern: "^-?\\d+(?:\\.\\d+)?$" })]);
const copilotQuotaSchema = obj({
  unlimited: opt(bool()),
  percent_remaining: opt(copilotCountSchema),
  remaining: opt(copilotCountSchema),
  quota_remaining: opt(copilotCountSchema),
  credits_used: opt(copilotCountSchema),
  entitlement: opt(copilotCountSchema),
  overage_permitted: opt(bool()),
  overage_count: opt(copilotCountSchema),
  quota_id: opt(str()),
  quota_reset_at: opt(union([num({ min: 0, max: 8_640_000_000_000 }), nul()])),
});
type CopilotQuota = Static<typeof copilotQuotaSchema>;

const copilotQuotaCountsSchema = opt(union([obj({ chat: opt(copilotCountSchema), completions: opt(copilotCountSchema) }), nul()]));

const copilotPayloadSchema = obj({
  copilot_plan: opt(str()),
  access_type_sku: opt(str()),
  quota_reset_date: opt(union([str(), nul()])),
  quota_reset_date_utc: opt(union([str(), nul()])),
  limited_user_reset_date: opt(union([str(), nul()])),
  token_based_billing: opt(bool()),
  monthly_quotas: copilotQuotaCountsSchema,
  limited_user_quotas: copilotQuotaCountsSchema,
  quota_snapshots: opt(union([map(unknown()), nul()])),
});

const COPILOT_FEATURES = ["premium_models", "premium_interactions", "chat", "completions"] as const;
type CopilotFeature = (typeof COPILOT_FEATURES)[number];
const COPILOT_FEATURE_SET = new Set<string>(COPILOT_FEATURES);

function copilotUsageEndpoint(enterpriseUrl: string | undefined): string {
  const host = enterpriseUrl?.trim();
  if (!host) return "https://api.github.com/copilot_internal/user";
  const invalidHost = () => new SubscriptionUsageError("Your GitHub Copilot sign-in no longer works. Sign in again under Global.");
  let url: URL;
  try {
    url = new URL(host.includes("://") ? host : `https://${host}`);
  } catch {
    throw invalidHost();
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port || url.pathname !== "/" || url.search || url.hash) {
    throw invalidHost();
  }
  const domain = url.hostname;
  if (domain === "github.com" || domain === "api.github.com") return "https://api.github.com/copilot_internal/user";
  if (!/^(?:api\.)?[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.ghe\.com$/.test(domain)) throw invalidHost();
  const apiHost = domain.startsWith("api.") ? domain : `api.${domain}`;
  return `https://${apiHost}/copilot_internal/user`;
}

export async function fetchGitHubCopilotSubscriptionUsage(githubToken: string, fetcher: Fetcher = fetch, enterpriseUrl?: string): Promise<SubscriptionUsage> {
  const msgs = subscriptionUsageMessages("GitHub Copilot");
  const payload = await fetchSubscriptionUsageJson(
    copilotUsageEndpoint(enterpriseUrl),
    {
      headers: {
        Authorization: `token ${githubToken}`,
        Accept: "application/json",
        "Editor-Version": "vscode/1.96.2",
        "Editor-Plugin-Version": "copilot-chat/0.26.7",
        "User-Agent": "GitHubCopilotChat/0.26.7",
        "X-Github-Api-Version": "2025-04-01",
      },
    },
    copilotPayloadSchema,
    {
      ...msgs,
      unavailable: (status) =>
        status === 403
          ? "GitHub doesn't let this account see its usage. If your company manages Copilot, ask them."
          : status === 429
            ? "GitHub had too many usage checks. Try again later."
            : msgs.unavailable(status),
    },
    fetcher,
  );

  const accountReset = parseSubscriptionUsageDate(
    payload.quota_reset_date_utc ?? payload.quota_reset_date ?? payload.limited_user_reset_date,
    msgs.unrecognized,
  );
  const checkedAt = new Date();
  const snapshots: Partial<Record<CopilotFeature, CopilotQuota>> = {};
  for (const feature of COPILOT_FEATURES) {
    const q = payload.quota_snapshots?.[feature];
    if (q == null) continue;
    if (checkValue(copilotQuotaSchema, q) !== undefined) throw new SubscriptionUsageError(msgs.unrecognized);
    snapshots[feature] = q as CopilotQuota;
  }
  const isMeteredQuota = (q: CopilotQuota) => {
    const ent = q.entitlement === undefined ? undefined : Number(q.entitlement);
    const rem = q.percent_remaining === undefined ? undefined : Number(q.percent_remaining);
    const qty = q.quota_remaining ?? q.remaining ?? q.credits_used;
    return (
      !q.unlimited &&
      ent !== 0 &&
      ent !== -1 &&
      ((rem !== undefined && Number.isFinite(rem)) ||
        (ent !== undefined && ent > 0 && Number.isFinite(ent) && qty !== undefined && Number.isFinite(Number(qty))))
    );
  };
  for (const [key, raw] of Object.entries(payload.quota_snapshots ?? {})) {
    if (COPILOT_FEATURE_SET.has(key) || checkValue(copilotQuotaSchema, raw) !== undefined) continue;
    const q = raw as CopilotQuota;
    const lower = key.toLowerCase();
    const feature: CopilotFeature | undefined = lower.includes("chat")
      ? "chat"
      : lower.includes("premium")
        ? "premium_interactions"
        : lower.includes("completion") || lower.includes("code")
          ? "completions"
          : undefined;
    if (!feature) continue;
    const existing = snapshots[feature];
    if (!existing || (!isMeteredQuota(existing) && isMeteredQuota(q))) {
      snapshots[feature] = { quota_id: key, ...q, credits_used: q.credits_used ?? existing?.credits_used };
    }
  }

  const free = payload.copilot_plan === "free" || payload.access_type_sku === "free_limited_copilot";
  const premiumLabel = payload.token_based_billing === true ? "AI credits" : payload.token_based_billing === false ? "Premium requests" : "Premium allowance";
  const allowances: ReportedAllowance[] = [];

  const toAllowance = (feature: CopilotFeature, q: CopilotQuota): ReportedAllowance => {
    const entitlement = q.entitlement === undefined ? undefined : Number(q.entitlement);
    if (entitlement !== undefined && (!Number.isFinite(entitlement) || (entitlement < 0 && entitlement !== -1))) {
      throw new SubscriptionUsageError(msgs.unrecognized);
    }
    const remainingCount = q.quota_remaining ?? q.remaining;
    const remainingQuantity = remainingCount === undefined ? null : Number(remainingCount);
    let remaining = q.percent_remaining === undefined ? undefined : Number(q.percent_remaining);
    if (remaining === undefined && entitlement !== undefined && entitlement > 0) {
      if (remainingQuantity !== null) remaining = (remainingQuantity / entitlement) * 100;
      else if (q.credits_used !== undefined) remaining = 100 - (Number(q.credits_used) / entitlement) * 100;
    }
    const overageCount = q.overage_count === undefined ? null : Number(q.overage_count);
    const creditsUsed = q.credits_used === undefined ? null : Number(q.credits_used);
    if (
      (remaining !== undefined && !Number.isFinite(remaining)) ||
      (remainingQuantity !== null && !Number.isFinite(remainingQuantity)) ||
      (overageCount !== null && (!Number.isFinite(overageCount) || overageCount < 0)) ||
      (creditsUsed !== null && (!Number.isFinite(creditsUsed) || creditsUsed < 0))
    ) {
      throw new SubscriptionUsageError(msgs.unrecognized);
    }
    const quotaReset = q.quota_reset_at != null && q.quota_reset_at > 0 ? new Date(Math.floor(q.quota_reset_at) * 1000) : null;
    const staleQuota = quotaReset !== null && quotaReset.getTime() <= checkedAt.getTime();
    const futureAccount = accountReset !== null && accountReset.getTime() > checkedAt.getTime();
    const reset = staleQuota && futureAccount ? accountReset : (quotaReset ?? accountReset);
    const label = feature === "chat" ? "Chat requests" : feature === "completions" ? "Code completions" : premiumLabel;
    return {
      quotaId: feature,
      sourceQuotaId: q.quota_id ?? null,
      label,
      unit:
        feature === "chat"
          ? "requests"
          : feature === "completions"
            ? "completions"
            : payload.token_based_billing === true
              ? "credits"
              : payload.token_based_billing === false
                ? "requests"
                : "unknown",
      selected: false,
      entitlement: entitlement ?? null,
      remaining: remainingQuantity,
      remainingPercent: remaining === undefined ? null : Math.max(0, Math.min(100, remaining)),
      remainingPercentSource: q.percent_remaining !== undefined ? "reported" : remaining === undefined ? "unknown" : "quantity-estimate",
      unlimited: q.unlimited === true || entitlement === -1,
      overageCount,
      overagePermitted: q.overage_permitted ?? null,
      creditsUsed,
      resetsAt: reset?.toISOString() ?? null,
    };
  };

  const isMetered = (entry: ReportedAllowance | undefined) =>
    entry !== undefined && !entry.unlimited && entry.entitlement !== 0 && entry.remainingPercent !== null;

  for (const feature of COPILOT_FEATURES) {
    const q = snapshots[feature];
    if (q) allowances.push(toAllowance(feature, q));
  }
  for (const feature of ["chat", "completions"] as const) {
    const total = payload.monthly_quotas?.[feature];
    const left = payload.limited_user_quotas?.[feature];
    if (total === undefined || left === undefined || Number(total) <= 0) continue;
    const idx = allowances.findIndex((a) => a.quotaId === feature);
    if (isMetered(allowances[idx])) continue;
    const fb = toAllowance(feature, { entitlement: total, remaining: left, quota_id: "monthly_quotas" });
    if (idx === -1) allowances.push(fb);
    else allowances[idx] = { ...fb, creditsUsed: allowances[idx]!.creditsUsed };
  }

  const find = (f: CopilotFeature) => allowances.find((a) => a.quotaId === f);
  const premium = (["premium_models", "premium_interactions"] as const).map(find).find((a) => a !== undefined && a.entitlement !== 0);
  const monthlyCompletions = find("completions");
  const primary = free
    ? find("chat")
    : isMetered(premium)
      ? premium
      : monthlyCompletions?.sourceQuotaId === "monthly_quotas" && isMetered(monthlyCompletions)
        ? monthlyCompletions
        : (premium ??
          (isMetered(monthlyCompletions) ? monthlyCompletions : undefined) ??
          find("premium_models") ??
          find("premium_interactions") ??
          find("chat"));

  if (primary) primary.selected = true;
  if (find("premium_models") && find("premium_interactions")) {
    find("premium_interactions")!.label = "Premium interactions";
  }
  const windows: UsageWindow[] = [];
  if (primary && isMetered(primary)) {
    const reset = primary.resetsAt === null ? null : new Date(primary.resetsAt);
    windows.push({
      periodBasis: "calendar-month-estimate",
      limitName: primary.label,
      meteredFeature: primary.quotaId,
      kind: "primary",
      usedPercent: 100 - primary.remainingPercent!,
      durationSeconds: monthlyDurationSeconds(reset),
      resetsAt: primary.resetsAt,
    });
  }

  return {
    plan: free ? "free" : (payload.copilot_plan ?? null),
    checkedAt: checkedAt.toISOString(),
    allowed: null,
    limitReached: null,
    allowances,
    windows,
  };
}

// ---------------------------------------------------------------------------
// 4. OpenCode Go (`https://opencode.ai/zen/go/v1/usage`)
// ---------------------------------------------------------------------------

const openCodeWindowSchema = obj({
  status: union([lit("ok"), lit("rate-limited")]),
  percent: num({ min: 0, max: 100 }),
  resetsAt: str(),
});
const openCodePayloadSchema = obj({
  usage: obj({
    rolling: openCodeWindowSchema,
    weekly: openCodeWindowSchema,
    monthly: openCodeWindowSchema,
  }),
});

export async function fetchOpenCodeGoSubscriptionUsage(apiKey: string, fetcher: Fetcher = fetch): Promise<SubscriptionUsage> {
  const msgs = subscriptionUsageMessages("OpenCode Go");
  const response = await requestSubscriptionUsage(
    "https://opencode.ai/zen/go/v1/usage",
    { headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" } },
    msgs.unreachable,
    fetcher,
  );
  if (response.status === 401) throw new SubscriptionUsageError(msgs.rejected);
  if (response.status === 403) {
    throw new SubscriptionUsageError("This API key has no OpenCode Go plan. Check your plan in the OpenCode Console.");
  }
  if (!response.ok) throw new SubscriptionUsageError(msgs.unavailable(response.status), usageRetryAfter(response));
  const { usage } = await readSubscriptionUsageJson(response, openCodePayloadSchema, msgs);
  const specs = [
    ["rolling", "Rolling", 5 * 3600],
    ["weekly", "Weekly", 7 * 86400],
    ["monthly", "Monthly", null],
  ] as const;
  const windows: UsageWindow[] = specs.map(([key, limitName, durationSeconds]) => {
    const w = usage[key];
    const reset = parseSubscriptionUsageDate(w.resetsAt, msgs.unrecognized);
    if (!reset) throw new SubscriptionUsageError(msgs.unrecognized);
    return {
      limitName,
      meteredFeature: null,
      wholePlan: true,
      kind: key === "rolling" ? "primary" : "secondary",
      usedPercent: w.percent,
      durationSeconds,
      resetsAt: reset.toISOString(),
      limitReached: w.status === "rate-limited",
    };
  });
  const limitReached = Object.values(usage).some((w) => w.status === "rate-limited");
  return { plan: null, checkedAt: new Date().toISOString(), allowed: !limitReached, limitReached, windows };
}

// ---------------------------------------------------------------------------
// 5. Radius (`https://radius.pi.dev/v1/billing`)
// ---------------------------------------------------------------------------

const radiusPayloadSchema = obj({
  currency: str({ pattern: "^[A-Za-z]{3}$" }),
  balance: obj({ available: num() }),
  current_period: obj({ ends_at: str(), actual_charged: num({ min: 0 }) }),
});

function normalizeGatewayOrigin(raw?: string | undefined): string {
  const trimmed = raw?.trim();
  if (!trimmed) return "https://radius.pi.dev";
  const url = trimmed.includes("://") ? trimmed : `https://${trimmed}`;
  const parsed = URL.parse(url);
  // Never forward a custom gateway's credentials to a fallback service on parse failure.
  if (!parsed || parsed.protocol !== "https:" || parsed.username || parsed.password) {
    throw new SubscriptionUsageError("The Radius address must start with https:// and hold no password.");
  }
  return parsed.origin;
}

const radiusContextSchema = obj({
  actor: obj({ principal_id: str({ min: 1 }) }),
  organization: obj({ id: str({ min: 1 }) }),
});

const radiusMembershipSchema = obj({
  tiers: arr(obj({ id: str(), label: str() })),
  membership: union([obj({ current_period_start: str(), current_period_end: str() }), nul()]),
  seats: arr(obj({ principal_id: str(), tier: str(), allowance: opt(num()), used: opt(num()) })),
});

const RADIUS_MESSAGES: SubscriptionUsageMessages = {
  unreachable: "Couldn't reach Radius. Check your internet connection, then refresh.",
  rejected: "Your Radius sign-in no longer works. Sign in again under Global.",
  unavailable: (status) => `Radius credits are unavailable (HTTP ${status}). Try again later.`,
  invalid: "Radius sent usage data that Loom can't read. Try again later.",
  unrecognized: "Radius sent usage data that Loom can't read. Try again later.",
};

type RadiusPlan = Pick<SubscriptionUsage, "plan" | "windows" | "details">;

/** The monthly credit of the signed-in person's own seat: Radius counts it apart from the balance they topped up. */
async function fetchRadiusPlan(origin: string, init: RequestInit, currency: string, fetcher: Fetcher): Promise<RadiusPlan | undefined> {
  const read = <S extends Schema<unknown>>(path: string, schema: S) =>
    fetchSubscriptionUsageJson(`${origin}/v1/${path}`, init, schema, RADIUS_MESSAGES, fetcher);
  const { actor, organization } = await read("context", radiusContextSchema);
  const { membership, seats, tiers } = await read(`organizations/${encodeURIComponent(organization.id)}/billing/membership`, radiusMembershipSchema);
  const seat = seats.find((each) => each.principal_id === actor.principal_id);
  if (!membership || !seat?.allowance || seat.used === undefined) return undefined;
  const start = parseSubscriptionUsageDate(membership.current_period_start, RADIUS_MESSAGES.unrecognized);
  const end = parseSubscriptionUsageDate(membership.current_period_end, RADIUS_MESSAGES.unrecognized);
  const amount = new Intl.NumberFormat("en-US", { style: "currency", currency });
  const left = Math.max(0, seat.allowance - seat.used);
  return {
    plan: tiers.find((tier) => tier.id === seat.tier)?.label ?? null,
    windows: [
      {
        limitName: "Plan credit",
        meteredFeature: null,
        kind: "primary",
        usedPercent: (seat.used / seat.allowance) * 100,
        durationSeconds: start && end ? (end.getTime() - start.getTime()) / 1000 : null,
        resetsAt: end?.toISOString() ?? null,
      },
    ],
    details: [{ label: "Plan credit left", value: `${amount.format(left)} of ${amount.format(seat.allowance)}` }],
  };
}

export async function fetchRadiusUsage(accessToken: string, fetcher: Fetcher = fetch, gatewayUrl?: string | undefined): Promise<SubscriptionUsage> {
  const origin = normalizeGatewayOrigin(gatewayUrl);
  const init = { headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" } };
  const billing = await fetchSubscriptionUsageJson(`${origin}/v1/billing`, init, radiusPayloadSchema, RADIUS_MESSAGES, fetcher);
  const plan = await fetchRadiusPlan(origin, init, billing.currency, fetcher).catch((error: unknown) => {
    // A credential that may not read plans still has its balance. Any other failure must not pass for "no plan".
    if (error instanceof SubscriptionUsageError && (error.status === 403 || error.status === 404)) return undefined;
    throw error;
  });
  return {
    plan: null,
    windows: [],
    ...plan,
    checkedAt: new Date().toISOString(),
    allowed: null,
    limitReached: null,
    balance: {
      currency: billing.currency,
      available: billing.balance.available,
      monthSpend: billing.current_period.actual_charged,
    },
  };
}

// ---------------------------------------------------------------------------
// 6. xAI (`https://cli-chat-proxy.grok.com/v1/billing?format=credits`)
// ---------------------------------------------------------------------------

const xaiNumberSchema = union([num(), str({ pattern: "^-?\\d+(?:\\.\\d+)?$" })]);
const xaiAmountSchema = opt(union([obj({ val: opt(xaiNumberSchema) }), nul()]));
const xaiNullableString = opt(union([str(), nul()]));
const xaiWalletSchema = obj({ val: opt(xaiNumberSchema) });
const xaiPayloadSchema = obj({
  subscriptionTier: xaiNullableString,
  config: obj({
    currentPeriod: opt(union([obj({ start: xaiNullableString, end: xaiNullableString }), nul()])),
    billingPeriodStart: xaiNullableString,
    billingPeriodEnd: xaiNullableString,
    creditUsagePercent: opt(union([num({ min: 0 }), nul()])),
    onDemandCap: xaiAmountSchema,
    onDemandUsed: xaiAmountSchema,
    subscriptionTier: xaiNullableString,
    prepaidBalance: opt(unknown()),
  }),
});

export async function fetchXaiSubscriptionUsage(accessToken: string, fetcher: Fetcher = fetch): Promise<SubscriptionUsage> {
  const msgs = subscriptionUsageMessages("xAI");
  const payload = await fetchSubscriptionUsageJson(
    "https://cli-chat-proxy.grok.com/v1/billing?format=credits",
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "X-XAI-Token-Auth": "xai-grok-cli",
        Accept: "application/json",
      },
    },
    xaiPayloadSchema,
    msgs,
    fetcher,
  );
  const { config } = payload;
  const [periodStart, periodEnd] = config.currentPeriod?.end
    ? [config.currentPeriod.start, config.currentPeriod.end]
    : [config.billingPeriodStart, config.billingPeriodEnd];
  const end = parseSubscriptionUsageDate(periodEnd, msgs.unrecognized);
  const start = parseSubscriptionUsageDate(periodStart, msgs.unrecognized);
  const cap = config.onDemandCap == null ? undefined : Number(config.onDemandCap.val ?? 0);
  const used = config.onDemandUsed == null ? undefined : Number(config.onDemandUsed.val ?? 0);
  if ([cap, used].some((v) => v !== undefined && (!Number.isFinite(v) || v < 0))) {
    throw new SubscriptionUsageError(msgs.unrecognized);
  }
  const onDemandPercent = cap !== undefined && cap > 0 && used !== undefined ? (used / cap) * 100 : undefined;
  const usedPercent = config.creditUsagePercent ?? onDemandPercent;
  if (usedPercent !== undefined && !Number.isFinite(usedPercent)) throw new SubscriptionUsageError(msgs.unrecognized);

  const cents =
    checkValue(xaiWalletSchema, config.prepaidBalance) === undefined ? Number((config.prepaidBalance as Static<typeof xaiWalletSchema>).val ?? 0) : undefined;
  const walletUsd = cents !== undefined && Number.isSafeInteger(cents) && cents >= 0 ? cents / 100 : undefined;
  if (usedPercent === undefined && end === null && walletUsd === undefined) {
    throw new SubscriptionUsageError(msgs.unrecognized);
  }
  const duration = start !== null && end !== null && end > start ? Math.round((end.getTime() - start.getTime()) / 1000) : null;

  const usage: SubscriptionUsage = {
    plan: config.subscriptionTier ?? payload.subscriptionTier ?? null,
    checkedAt: new Date().toISOString(),
    allowed: null,
    limitReached: usedPercent === undefined ? null : usedPercent >= 100,
    windows:
      usedPercent === undefined
        ? []
        : [
            {
              limitName: "Grok",
              meteredFeature: null,
              wholePlan: true,
              kind: "primary",
              usedPercent,
              durationSeconds: duration !== null && duration > 0 ? duration : null,
              resetsAt: end?.toISOString() ?? null,
            },
          ],
  };
  if (walletUsd !== undefined) {
    usage.balance = { currency: "USD", available: walletUsd, monthSpend: null };
  }
  return usage;
}

// ---------------------------------------------------------------------------
// 7. OpenRouter (`https://openrouter.ai/api/v1/key`)
// ---------------------------------------------------------------------------

const openRouterDataSchema = obj({
  label: opt(union([str(), nul()])),
  usage: num({ min: 0 }),
  limit: opt(union([num({ min: 0 }), nul()])),
  limit_remaining: opt(union([num(), nul()])),
  limit_reset: opt(union([str(), nul()])),
  usage_daily: opt(union([num({ min: 0 }), nul()])),
  usage_weekly: opt(union([num({ min: 0 }), nul()])),
  usage_monthly: opt(union([num({ min: 0 }), nul()])),
  is_free_tier: opt(union([bool(), nul()])),
});
const openRouterPayloadSchema = obj({ data: openRouterDataSchema });

export async function fetchOpenRouterUsage(apiKey: string, fetcher: Fetcher = fetch): Promise<SubscriptionUsage> {
  const msgs = subscriptionUsageMessages("OpenRouter");
  const { data } = await fetchSubscriptionUsageJson(
    "https://openrouter.ai/api/v1/key",
    { headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" } },
    openRouterPayloadSchema,
    msgs,
    fetcher,
  );
  const limit = data.limit ?? null;
  const remaining = data.limit_remaining ?? (limit !== null ? Math.max(0, limit - data.usage) : null);
  const windows: UsageWindow[] = [];
  if (limit !== null && limit > 0) {
    const usedPercent = Math.max(0, Math.min(100, (data.usage / limit) * 100));
    windows.push({
      limitName: "Key limit",
      meteredFeature: null,
      kind: "primary",
      usedPercent,
      durationSeconds: null,
      resetsAt: null,
      ...(usedPercent >= 100 ? { limitReached: true } : {}),
    });
  }
  const details: { label: string; value: string }[] = [];
  const usd = (val: number) => `$${val.toFixed(2)}`;
  if (data.usage_daily != null) details.push({ label: "Spent today", value: usd(data.usage_daily) });
  if (data.usage_weekly != null) details.push({ label: "Spent this week", value: usd(data.usage_weekly) });
  if (data.usage_monthly != null) details.push({ label: "Spent this month", value: usd(data.usage_monthly) });
  details.push({ label: "Spent in total", value: usd(data.usage) });
  if (data.limit_reset) details.push({ label: "Limit reset", value: data.limit_reset });

  return {
    plan: data.is_free_tier === true ? "Free tier" : null,
    checkedAt: new Date().toISOString(),
    allowed: null,
    limitReached: remaining !== null ? remaining <= 0 : null,
    windows,
    ...(remaining !== null ? { balance: { currency: "USD", available: remaining, monthSpend: data.usage_monthly ?? null } } : {}),
    details,
  };
}

// ---------------------------------------------------------------------------
// 8. DeepSeek (`https://api.deepseek.com/user/balance`)
// ---------------------------------------------------------------------------

const deepSeekBalanceInfoSchema = obj({
  currency: str(),
  total_balance: str(),
  granted_balance: opt(str()),
  topped_up_balance: opt(str()),
});
const deepSeekPayloadSchema = obj({
  is_available: opt(bool()),
  balance_infos: arr(deepSeekBalanceInfoSchema),
});

export async function fetchDeepSeekUsage(apiKey: string, fetcher: Fetcher = fetch): Promise<SubscriptionUsage> {
  const msgs = subscriptionUsageMessages("DeepSeek");
  const payload = await fetchSubscriptionUsageJson(
    "https://api.deepseek.com/user/balance",
    { headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" } },
    deepSeekPayloadSchema,
    msgs,
    fetcher,
  );
  const chosen = payload.balance_infos.find((b) => b.currency.toUpperCase() === "USD") ?? payload.balance_infos[0] ?? undefined;
  if (!chosen) throw new SubscriptionUsageError(msgs.unrecognized);
  const available = Number.parseFloat(chosen.total_balance);
  if (!Number.isFinite(available)) throw new SubscriptionUsageError(msgs.unrecognized);
  const details: { label: string; value: string }[] = [];
  const sym = chosen.currency.toUpperCase() === "USD" ? "$" : `${chosen.currency.toUpperCase()} `;
  if (chosen.topped_up_balance !== undefined) {
    const topUp = Number.parseFloat(chosen.topped_up_balance);
    if (Number.isFinite(topUp)) details.push({ label: "Topped up", value: `${sym}${topUp.toFixed(2)}` });
  }
  if (chosen.granted_balance !== undefined) {
    const granted = Number.parseFloat(chosen.granted_balance);
    if (Number.isFinite(granted) && granted > 0) {
      details.push({ label: "Free credit", value: `${sym}${granted.toFixed(2)}` });
    }
  }
  const limitReached = payload.is_available === false || available <= 0;
  return {
    plan: null,
    checkedAt: new Date().toISOString(),
    allowed: payload.is_available ?? available > 0,
    limitReached,
    windows: [],
    balance: { currency: chosen.currency.toUpperCase(), available, monthSpend: null },
    ...(details.length > 0 ? { details } : {}),
  };
}

// ---------------------------------------------------------------------------
// 9. Moonshot AI / Kimi (`https://api.moonshot.ai/v1/users/me/balance` & `.cn`)
// ---------------------------------------------------------------------------

const moonshotPayloadSchema = obj({
  data: obj({
    available_balance: num(),
    voucher_balance: opt(num()),
    cash_balance: opt(num()),
  }),
});

export async function fetchMoonshotUsage(apiKey: string, fetcher: Fetcher = fetch, region: "global" | "cn" = "global"): Promise<SubscriptionUsage> {
  const label = region === "cn" ? "Moonshot AI CN" : "Moonshot AI";
  const host = region === "cn" ? "https://api.moonshot.cn" : "https://api.moonshot.ai";
  const currency = region === "cn" ? "CNY" : "USD";
  const sym = region === "cn" ? "CN¥" : "$";
  const msgs = subscriptionUsageMessages(label);
  const { data } = await fetchSubscriptionUsageJson(
    `${host}/v1/users/me/balance`,
    { headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" } },
    moonshotPayloadSchema,
    msgs,
    fetcher,
  );
  const details: { label: string; value: string }[] = [];
  if (data.cash_balance !== undefined) {
    details.push({ label: "Cash", value: `${sym}${data.cash_balance.toFixed(2)}` });
  }
  if (data.voucher_balance !== undefined && data.voucher_balance > 0) {
    details.push({ label: "Vouchers", value: `${sym}${data.voucher_balance.toFixed(2)}` });
  }
  return {
    plan: null,
    checkedAt: new Date().toISOString(),
    allowed: data.available_balance > 0,
    limitReached: data.available_balance <= 0,
    windows: [],
    balance: { currency, available: data.available_balance, monthSpend: null },
    ...(details.length > 0 ? { details } : {}),
  };
}
