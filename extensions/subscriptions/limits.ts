// What a reported limit means to a person: how much is used, when it starts over, whether it lasts until then.
import { estimatedTimeToHitLimitSeconds, type ReportedAllowance, type SubscriptionAccount, type UsageWindow, usageWindowTiming } from "./contract.ts";
import { EXTRA_USAGE_OFF, EXTRA_USAGE_ON } from "./window-math.ts";

const numbers = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
const times = new Intl.DateTimeFormat(undefined, { timeStyle: "short" });
const timestamps = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

const clamp = (percent: number) => Math.max(0, Math.min(100, percent));

export const percent = (value: number) => `${Math.round(value)}%`;

export function money(currency: string, value: number): string {
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency }).format(value);
  } catch {
    return `${currency} ${value.toFixed(2)}`;
  }
}

/** The time alone for today, with the date for another day. */
export function timestamp(at: string): string {
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return at;
  return (date.toDateString() === new Date().toDateString() ? times : timestamps).format(date);
}

/** As short as it still helps: days alone from a day on, hours alone from ten. */
export function duration(seconds: number): string {
  if (seconds < 60) return "<1m";
  const minutes = Math.floor(seconds / 60);
  if (minutes >= 1440) return `${Math.round(minutes / 1440)}d`;
  const hours = Math.floor(minutes / 60);
  if (hours === 0) return `${minutes}m`;
  return `${hours}h${hours < 10 && minutes % 60 ? ` ${minutes % 60}m` : ""}`;
}

/** A plan as people know it: `individual_pro` is Pro. */
export function planName(plan: string): string {
  const name = plan.replace(/^individual_/, "").replaceAll("_", " ");
  return name.charAt(0).toUpperCase() + name.slice(1);
}

export type Tone = "neutral" | "warning" | "reached";

export interface LimitView {
  readonly label: string;
  readonly used: number;
  /** When it starts over; empty where the provider doesn't say. */
  readonly resets: string;
  /** Only for a limit worth a warning: when it would run out. */
  readonly forecast: string | undefined;
  readonly tone: Tone;
}

/** Even use is ahead of itself by chance early on; from here on running out is worth a colour. */
const WORTH_A_WARNING = 50;

/** What providers call the limit on everything. Under the account's own name only its length says something. */
const WHOLE_PLAN = new Set(["Claude", "Codex", "Grok", "Rolling", "Weekly", "Monthly"]);

function limitName(seconds: number | null): string {
  if (seconds === null) return "";
  const days = seconds / 86400;
  if (days >= 28 && days <= 31) return "Monthly limit";
  if (days === 7) return "Weekly limit";
  if (days === 1) return "Daily limit";
  if (Number.isInteger(days)) return `${days}-day limit`;
  const hours = seconds / 3600;
  return Number.isInteger(hours) ? `${hours}-hour limit` : "";
}

/** The shortest name that tells `limit` from its `siblings`: beside a limit on everything, one on a model alone says so. */
function limitLabel(limit: UsageWindow, siblings: readonly UsageWindow[]): string {
  const name = limitName(limit.durationSeconds);
  if (name && WHOLE_PLAN.has(limit.limitName)) return name;
  const twins = siblings.filter((each) => each.limitName === limit.limitName);
  if (name && twins.length > 1) return `${limit.limitName}, ${name.toLowerCase()}`;
  return limit.meteredFeature !== null && siblings.some((each) => WHOLE_PLAN.has(each.limitName)) ? `${limit.limitName} only` : limit.limitName;
}

export function limitView(limit: UsageWindow, now: number, siblings: readonly UsageWindow[] = [limit]): LimitView {
  const timing = usageWindowTiming(limit, new Date(now));
  const untilReset = limit.resetsAt === null ? undefined : Date.parse(limit.resetsAt) - now;
  const runsOutIn = estimatedTimeToHitLimitSeconds({ reported: limit, timing });
  const reached = limit.limitReached === true || limit.usedPercent >= 100;
  const warns = !reached && timing.state === "active" && Number.isFinite(runsOutIn) && limit.usedPercent >= WORTH_A_WARNING;
  return {
    label: limitLabel(limit, siblings),
    used: clamp(limit.usedPercent),
    resets: untilReset === undefined ? "" : untilReset <= 0 ? "resets now" : `resets in ${duration(untilReset / 1000)}`,
    forecast: warns ? `At this pace, runs out in ${duration(runsOutIn)}` : undefined,
    tone: reached ? "reached" : warns ? "warning" : "neutral",
  };
}

/** An account's limits: those in use, by it or by another of its `group`, and those a plan has but nothing was spent of. */
export function limitsOf(
  account: SubscriptionAccount,
  group: readonly SubscriptionAccount[] = [account],
): {
  readonly shown: readonly UsageWindow[];
  readonly unused: readonly UsageWindow[];
} {
  const windows = account.usage?.windows ?? [];
  const spent = new Set(group.flatMap(({ usage }) => usage?.windows ?? []).flatMap((limit) => (limit.usedPercent > 0 ? [limit.limitName] : [])));
  const used = windows.filter((limit) => spent.has(limit.limitName) || !limit.meteredFeature || limit.limitReached);
  const shown = used.length === 0 ? windows.slice(0, 1) : used;
  return { shown, unused: windows.filter((limit) => !shown.includes(limit)) };
}

/** The `most` fullest limits, in the order the provider gave them. */
export function fullest(limits: readonly UsageWindow[], most: number): readonly UsageWindow[] {
  const kept = new Set(limits.toSorted((a, b) => b.usedPercent - a.usedPercent).slice(0, most));
  return limits.filter((limit) => kept.has(limit));
}

export type Fact = readonly [label: string, value: string];

/** What an account reports besides its limits: what is left first, and nothing that is zero or already said. */
export function accountFacts({ usage, provider }: SubscriptionAccount): readonly Fact[] {
  if (!usage) return [];
  const { balance, credits, resets, details = [] } = usage;
  // Radius counts what a person topped up apart from their plan.
  const extra = provider === "radius" && usage.windows.length > 0;
  const facts: Fact[] = [];
  if (credits?.unlimited) facts.push(["Credits left", "Unlimited"]);
  else if (credits?.balance != null)
    facts.push(["Credits left", Number.isFinite(Number(credits.balance)) ? numbers.format(Number(credits.balance)) : credits.balance]);
  if (balance) facts.push([extra ? "Extra credit left" : "Credit left", money(balance.currency, balance.available)]);
  for (const { label, value } of details)
    if (label !== EXTRA_USAGE_OFF.label || value !== EXTRA_USAGE_OFF.value)
      facts.push([label, value === EXTRA_USAGE_ON.value && label === EXTRA_USAGE_ON.label ? "On, can cost extra" : value]);
  if (balance && balance.monthSpend !== null && !details.some(({ label }) => label === "Spent this month"))
    facts.push([extra ? "Extra spent this month" : "Spent this month", money(balance.currency, balance.monthSpend)]);
  if (resets && resets.available > 0) facts.push(["Early resets left", numbers.format(resets.available)]);
  return facts;
}

/** The allowances without a bar of their own, a fact each, and what goes on past any of them. */
export function allowanceFacts({ usage }: SubscriptionAccount): readonly Fact[] {
  const metered = new Set(usage?.windows.map((limit) => limit.meteredFeature));
  return (usage?.allowances ?? []).flatMap((allowance): Fact[] => {
    if (allowance.entitlement === 0) return [];
    const { label, overageCount, overagePermitted } = allowance;
    const facts: Fact[] = metered.has(allowance.quotaId) ? [] : [[label, allowanceLeft(allowance)]];
    if (overageCount) facts.push([`${label} over the limit`, numbers.format(overageCount)]);
    else if (overagePermitted) facts.push([`${label} past the limit`, "Allowed"]);
    return facts;
  });
}

function allowanceLeft({ unlimited, remaining, entitlement, remainingPercent }: ReportedAllowance): string {
  if (unlimited) return "Unlimited";
  if (remaining !== null) return `${numbers.format(remaining)}${entitlement === null ? "" : ` of ${numbers.format(entitlement)}`} left`;
  return remainingPercent === null ? "Not reported" : `${percent(remainingPercent)} left`;
}
