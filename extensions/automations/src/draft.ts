// What the form holds, and how it becomes a plan. No host imports, so the tests need no page.
import { planOf, type When } from "./when.ts";

export const REPEATS = ["hour", "day", "weekdays", "week", "once", "webhook", "custom"] as const;
export type Repeat = (typeof REPEATS)[number];

export type Draft = {
  readonly task: string;
  /** Empty: `nameOf` its task. */
  readonly name: string;
  readonly check: string;
  readonly repeat: Repeat;
  /** "09:00". */
  readonly time: string;
  /** 0 is Sunday. */
  readonly weekday: number;
  /** "2027-01-05T09:00", as the date field writes it: the person's own time. */
  readonly moment: string;
  readonly cron: string;
  readonly timezone: string;
  /** Whether a webhook call makes it run before its plan does. */
  readonly bell: boolean;
};

export function emptyDraft(now: Date, timezone: string): Draft {
  const later = new Date(now.getTime() + 3_600_000);
  return { task: "", name: "", check: "", repeat: "day", time: "09:00", weekday: 1, moment: fieldMoment(later), cron: "0 9 * * *", timezone, bell: false };
}

export function draftOf(automation: { name: string; task: string; check: string; when: When }, now: Date, timezone: string): Draft {
  const { name, task, check, when } = automation;
  const draft = { ...emptyDraft(now, timezone), name, task, check };
  if (when.kind === "webhook") return { ...draft, repeat: "webhook" };
  if (when.kind === "once") return { ...draft, repeat: "once", moment: fieldMoment(new Date(when.at)) };
  const known = { ...draft, cron: when.cron, timezone: when.timezone, bell: when.webhook === true };
  const plan = planOf(when.cron);
  if (plan.kind === "hourly" && plan.every === 1 && plan.minute === 0) return { ...known, repeat: "hour" };
  if (plan.kind !== "days") return { ...known, repeat: "custom" };
  const time = `${two(plan.hour)}:${two(plan.minute)}`;
  if (plan.days.length === 7) return { ...known, repeat: "day", time };
  if (plan.days.join() === "1,2,3,4,5") return { ...known, repeat: "weekdays", time };
  const [weekday, ...others] = plan.days;
  return weekday !== undefined && others.length === 0 ? { ...known, repeat: "week", time, weekday } : { ...known, repeat: "custom" };
}

/** The plan of `draft`; `undefined` while a field it needs is empty. */
export function whenOf(draft: Draft): When | undefined {
  const { repeat, time, weekday, moment, cron, bell } = draft;
  const plan = { kind: "cron", timezone: draft.timezone, ...(bell ? { webhook: true } : {}) } as const;
  if (repeat === "webhook") return { kind: "webhook" };
  if (repeat === "once") {
    const at = new Date(moment).getTime();
    return Number.isNaN(at) ? undefined : { kind: "once", at };
  }
  if (repeat === "custom") return cron.trim() === "" ? undefined : { ...plan, cron: cron.trim() };
  if (repeat === "hour") return { ...plan, cron: "0 * * * *" };
  const [hour, minute] = time.split(":").map(Number);
  if (hour === undefined || minute === undefined || Number.isNaN(hour + minute)) return undefined;
  const days = { day: "*", weekdays: "1-5", week: `${weekday}` }[repeat];
  return { ...plan, cron: `${minute} ${hour} * * ${days}` };
}

const NAME_LENGTH = 40;

/** A name for a person who gives none: the start of the task, cut at a word. */
export function nameOf(task: string): string {
  const line = task.trim().split("\n", 1)[0] ?? "";
  if (line.length <= NAME_LENGTH) return line.replace(/[.:]$/, "");
  const cut = line.slice(0, NAME_LENGTH);
  const word = cut.lastIndexOf(" ");
  return `${word > 0 ? cut.slice(0, word) : cut}…`;
}

const two = (part: number) => `${part}`.padStart(2, "0");

function fieldMoment(date: Date): string {
  return `${dayOf(date)}T${two(date.getHours())}:${two(date.getMinutes())}`;
}

/** The day of `date` here: "2027-01-05". */
export function dayOf(date: Date): string {
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}
