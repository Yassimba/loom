// Shared wire contract, data schemas, and personal preferences for `yassimba.subscriptions`.

import { arr, bool, int, KindName, lit, method, nul, num, obj, oneOf, opt, Server, SessionId, type Static, str, union } from "@earendil-works/pi-roam/v1";
import { ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { subscriptionsPlugin } from "./plugin.ts";

const SUBSCRIPTION_PROVIDERS = [
  "github-copilot",
  "openai-codex",
  "openai",
  "anthropic",
  "xai",
  "radius",
  "opencode-go",
  "openrouter",
  "deepseek",
  "moonshotai",
  "moonshotai-cn",
] as const;

/** `other`: another plugin reads its usage (`UsageSources`), and `thingKind` says what it is. */
export const SubscriptionProvider = oneOf(...SUBSCRIPTION_PROVIDERS, "other");
export type SubscriptionProvider = Static<typeof SubscriptionProvider>;

export function isSubscriptionProvider(value: string): value is (typeof SUBSCRIPTION_PROVIDERS)[number] {
  return (SUBSCRIPTION_PROVIDERS as readonly string[]).includes(value);
}

export const ReportedAllowanceSchema = obj({
  quotaId: str(),
  sourceQuotaId: union([str(), nul()]),
  label: str(),
  unit: oneOf("requests", "credits", "completions", "unknown"),
  selected: bool(),
  entitlement: union([num(), nul()]),
  remaining: union([num(), nul()]),
  remainingPercent: union([num(), nul()]),
  remainingPercentSource: oneOf("reported", "quantity-estimate", "unknown"),
  unlimited: bool(),
  overageCount: union([num(), nul()]),
  overagePermitted: union([bool(), nul()]),
  creditsUsed: union([num(), nul()]),
  resetsAt: union([str(), nul()]),
});

export type ReportedAllowance = Static<typeof ReportedAllowanceSchema>;

export const UsageWindowSchema = obj({
  periodBasis: opt(lit("calendar-month-estimate")),
  limitName: str(),
  meteredFeature: union([str(), nul()]),
  kind: oneOf("primary", "secondary"),
  usedPercent: num(),
  durationSeconds: union([num(), nul()]),
  resetsAt: union([str(), nul()]),
  limitReached: opt(bool()),
  /** It is the limit on everything: people know it by its length, not by its name. */
  wholePlan: opt(bool()),
});

export type UsageWindow = Static<typeof UsageWindowSchema>;

export const SubscriptionUsageSchema = obj({
  plan: union([str(), nul()]),
  checkedAt: str(),
  allowed: union([bool(), nul()]),
  limitReached: union([bool(), nul()]),
  credits: opt(obj({ unlimited: bool(), balance: union([str(), nul()]) })),
  resets: opt(obj({ available: int({ min: 0 }) })),
  balance: opt(obj({ currency: str(), available: num(), monthSpend: union([num(), nul()]) })),
  /** Whether the account goes on past its limits for money. */
  extraUsage: opt(bool()),
  /** For people to read alone: nothing is decided by it. */
  details: opt(arr(obj({ label: str(), value: str() }))),
  allowances: opt(arr(ReportedAllowanceSchema)),
  windows: arr(UsageWindowSchema),
});

export type SubscriptionUsage = Static<typeof SubscriptionUsageSchema>;

export const SubscriptionAccountSchema = obj({
  providerId: ProviderId,
  thingKind: opt(KindName),
  accountName: str(),
  /** Whose sign-in it is. Only owners get it, never agents. */
  email: opt(str()),
  provider: SubscriptionProvider,
  usage: union([SubscriptionUsageSchema, nul()]),
  /** The page that shows the usage, where the provider tells it nowhere else. */
  usageUrl: opt(str()),
  stale: bool(),
  error: union([str(), nul()]),
});

export type SubscriptionAccount = Static<typeof SubscriptionAccountSchema>;

/** What a chat stores where it went on with another account: the account's id alone, as everyone in the session can read it. */
export type AccountSwitchedData = { readonly provider: string };
export const AccountSwitched = subscriptionsPlugin.entry<AccountSwitchedData>("account-switched");

/** Controls whether the fixed Subscriptions pane appears at the bottom of the Coding sidebar. */
export const RailPanelPreference = subscriptionsPlugin.preference<boolean>("rail-panel", {
  version: 1,
  schema: bool(),
  default: true,
});

/** The accounts as last read, for owners' pages. */
export const Subscriptions = subscriptionsPlugin.remote("subscriptions", {
  version: 7,
  params: {},
  hostAddress: () => Server(),
  admission: obj({}),
  state: {
    accounts: arr(SubscriptionAccountSchema),
    /** Whether chats go on with another Claude account at a limit. */
    autoSwitch: bool(),
  },
  methods: {
    /** Reads the accounts again. `manual`: a person asks, so sooner than a page does by itself. */
    refresh: method(obj({ manual: bool() })),
    setAutoSwitch: method(obj({ on: bool() })),
  },
});

/** Worker-scoped read-only contract returning redacted subscription windows & credit balances (zero OAuth tokens). */
export const SubscriptionsWorkerReader = subscriptionsPlugin.remote("worker-reader", {
  version: 6,
  params: {},
  hostAddress: () => Server(),
  admission: obj({ session: SessionId }),
  state: {},
  methods: {
    list: method(
      obj({
        refresh: opt(bool()),
        providerId: opt(ProviderId),
      }),
      obj({ accounts: arr(SubscriptionAccountSchema), autoSwitch: bool() }),
    ),
  },
});
