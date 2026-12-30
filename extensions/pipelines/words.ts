import type { MessagesOf, Translator } from "@earendil-works/pi-roam/v1";
import type { Change } from "./contract.ts";
import type { messages } from "./messages.ts";
import type { Need } from "./src/need.ts";

export type T = Translator<typeof messages.namespace, MessagesOf<typeof messages>>;

export const siteOf = (repo: string) => (repo.startsWith("github.") ? "GitHub" : "GitLab");
export const numberText = (repo: string, number: number) => (number > 0 ? `${siteOf(repo) === "GitHub" ? "#" : "!"}${number}` : "");

/** Without the kind of change that some put in front of it: "feat(map): show it" is "Show it". */
export function shortTitle(title: string): string {
  const short = title.replace(/^(build|chore|ci|docs|feat|fix|perf|refactor|revert|style|test)(\([^)]*\))?!?: */, "");
  return short === "" ? title : short.charAt(0).toLocaleUpperCase() + short.slice(1);
}

const firstName = (name: string) => name.split(" ")[0] ?? "";

/** All of why a change needs something. */
export function reasonText({ reason }: Need, change: Change, t: T): string {
  if (reason === "failed") return change.failedJob === "" ? t("failed") : t("jobFailed", change.failedJob);
  if (reason === "asksReview") return t("asksReview", firstName(change.author));
  return t(reason);
}

/** What the button beside it doesn't say yet: what is wrong, or what it waits for. */
export function newsText(need: Need, change: Change, t: T): string {
  return need.act === undefined || need.act === "fix" || need.act === "solve" ? reasonText(need, change, t) : "";
}

export const authorText = ({ mine, author }: Change) => (mine ? "" : firstName(author));

const STEPS = [
  [60, "minute"],
  [24, "hour"],
  [30, "day"],
] as const;
/** How long ago, as short as it gets: "9h", "4d". Before that the date, as a month and a minute are both "m". */
export function agoText(at: number, now: number): string {
  let count = Math.max(1, Math.round((now - at) / 60_000));
  for (const [size, unit] of STEPS) {
    if (count < size) return new Intl.NumberFormat(undefined, { style: "unit", unit, unitDisplay: "narrow" }).format(count);
    count = Math.round(count / size);
  }
  const date = new Date(at);
  const thisYear = date.getFullYear() === new Date(now).getFullYear();
  return date.toLocaleDateString(undefined, { month: "short", ...(thisYear ? { day: "numeric" } : { year: "numeric" }) });
}

export function durationText(seconds: number): string {
  const format = (value: number, unit: string) => new Intl.NumberFormat(undefined, { style: "unit", unit, unitDisplay: "narrow" }).format(value);
  if (seconds < 60) return format(Math.round(seconds), "second");
  const rest = Math.round(seconds % 60);
  return `${format(Math.floor(seconds / 60), "minute")}${rest > 0 && seconds < 600 ? ` ${format(rest, "second")}` : ""}`;
}

export function dayText(day: string, now: number, t: T): string {
  const at = new Date(`${day}T12:00:00`);
  if (new Date(now).toDateString() === at.toDateString()) return t("today");
  return at.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
}

/** Always as wide, so that what is beside it lines up. */
export const clockText = (at: number) => new Date(at).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
