import type { MessagesOf, Static, Translator } from "@earendil-works/pi-roam/v1";
import cronstrue from "cronstrue";
import { useEffect, useState } from "react";
import type { When } from "./contract.ts";
import type { messages } from "./messages.ts";
import { planOf } from "./src/when.ts";

export type T = Translator<typeof messages.namespace, MessagesOf<typeof messages>>;

export function planText(when: Static<typeof When>, now: number, t: T): string {
  if (when.kind === "webhook") return t("onWebhook");
  if (when.kind === "once") return capital(momentText(when.at, now));
  const said = when.webhook ? t("orWebhook", cronText(when.cron, t)) : cronText(when.cron, t);
  return when.timezone === Intl.DateTimeFormat().resolvedOptions().timeZone ? said : t("inZone", said, when.timezone);
}

const capital = (text: string) => text.charAt(0).toLocaleUpperCase() + text.slice(1);

function cronText(cron: string, t: T): string {
  const plan = planOf(cron);
  if (plan.kind === "other") return otherText(cron);
  if (plan.kind === "minutes") return t("everyMinutes", plan.every);
  if (plan.kind === "hourly") return t("everyHours", plan.every, plan.minute);
  const time = new Date(Date.UTC(2023, 0, 1, plan.hour, plan.minute)).toLocaleTimeString(undefined, { timeStyle: "short", timeZone: "UTC" });
  if (plan.days.length === 7) return t("everyDay", time);
  if (plan.days.join() === "1,2,3,4,5") return t("weekdays", time);
  const names = plan.days.map((day) => new Date(Date.UTC(2023, 0, 1 + day)).toLocaleDateString(undefined, { weekday: "long", timeZone: "UTC" }));
  return t("onDays", new Intl.ListFormat(undefined, { type: "conjunction" }).format(names), time);
}

/** Shows the cron line itself where words would be wrong or are missing. */
export function otherText(cron: string): string {
  if (hasUnevenStep(cron)) return cron;
  const hour12 = new Intl.DateTimeFormat(undefined, { hour: "numeric" }).resolvedOptions().hour12 === true;
  try {
    return cronstrue.toString(cron, { use24HourTimeFormat: !hour12, trimHoursLeadingZero: hour12 });
  } catch {
    return cron;
  }
}

// Steps start again each hour, day or month, so "*/7" is not really every 7 minutes.
function hasUnevenStep(cron: string): boolean {
  const [minute = "", hour = "", date = ""] = cron.trim().split(/\s+/);
  const isUneven = (field: string, size: number) => [...field.matchAll(/\/(\d+)/g)].some(([, step]) => size % Number(step) !== 0);
  return isUneven(minute, 60) || isUneven(hour, 24) || date.includes("/");
}

const HOUR = 3_600_000;

export function momentText(at: number, now: number): string {
  const relative = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
  if (Math.abs(at - now) < 60_000) return relative.format(0, "second");
  if (Math.abs(at - now) < HOUR) return relative.format(Math.round((at - now) / 60_000), "minute");
  const time = new Date(at).toLocaleTimeString(undefined, { timeStyle: "short" });
  const days = Math.round((new Date(at).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / (24 * HOUR));
  const sameYear = new Date(at).getFullYear() === new Date(now).getFullYear();
  const day =
    Math.abs(days) <= 1
      ? relative.format(days, "day")
      : new Date(at).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }) });
  return `${day}, ${time}`;
}

export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}
