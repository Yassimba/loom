// When an automation runs, and how that is said. No host imports, so both the server and the page can use it.
export type When =
  /** With `webhook`, a call says to look now, before the plan does. */
  | { readonly kind: "cron"; readonly cron: string; readonly timezone: string; readonly webhook?: boolean | undefined }
  | { readonly kind: "once"; readonly at: number }
  | { readonly kind: "webhook" };

export const hasWebhook = (when: When) => when.kind === "webhook" || (when.kind === "cron" && when.webhook === true);

const YEAR_MS = 365 * 24 * 60 * 60_000;

/**
 * The engine only knows cron. A moment is the yearly cron line that next matches at that moment; the automation is done
 * after its first run, so it never comes round again.
 */
export function cronOf(when: Exclude<When, { kind: "webhook" }>): { cron: string; timezone: string } {
  if (when.kind === "cron") return { cron: when.cron, timezone: when.timezone };
  const at = new Date(when.at);
  const fields = [at.getUTCSeconds(), at.getUTCMinutes(), at.getUTCHours(), at.getUTCDate(), at.getUTCMonth() + 1, "*"];
  return { cron: fields.join(" "), timezone: "UTC" };
}

/** An ISO time with a zone, as a whole second. Throws a text that tells the agent what to write instead. */
export function momentOf(text: string, now: number): number {
  if (!/(?:Z|[+-]\d\d:?\d\d)$/.test(text)) throw new Error(`"${text}" has no time zone: write it like 2027-01-05T09:00:00+01:00`);
  const at = Math.ceil(Date.parse(text) / 1000) * 1000;
  if (Number.isNaN(at)) throw new Error(`"${text}" is no time: write it like 2027-01-05T09:00:00+01:00`);
  if (at <= now) throw new Error(`${text} has passed: it is ${new Date(now).toISOString()} now`);
  if (at - now >= YEAR_MS) throw new Error("a one-off can be at most a year ahead");
  return at;
}

/** A cron line of five fields: with seconds an automation could run every second. */
export function checkCron(cron: string): void {
  if (cron.trim().split(/\s+/).length !== 5) throw new Error('write `cron` with five fields, like "0 9 * * 1-5" for 09:00 on weekdays');
}

/** What a check found that is worth a run: the lines it did not say last time. */
export function newsIn(output: string, seen: string): string | undefined {
  const known = new Set(linesOf(seen));
  return (
    linesOf(output)
      .filter((line) => !known.has(line))
      .join("\n") || undefined
  );
}

const linesOf = (text: string) =>
  text
    .split("\n")
    .map((line) => line.trimEnd())
    .filter((line) => line !== "");

/** A cron line people can read, as far as it is a common one. Days are 0 (Sunday) to 6. */
export type Plan =
  | { readonly kind: "minutes"; readonly every: number }
  | { readonly kind: "hourly"; readonly every: number; readonly minute: number }
  | { readonly kind: "days"; readonly days: readonly number[]; readonly hour: number; readonly minute: number }
  | { readonly kind: "other" };

const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

export function planOf(cron: string): Plan {
  const [minute = "", hour = "", date = "", month = "", day = ""] = cron.trim().toLowerCase().split(/\s+/);
  if (date !== "*" || month !== "*") return { kind: "other" };
  const every = /^\*(?:\/(\d+))?$/.exec(minute);
  // A step that doesn't fit the hour, or the day, isn't the same each time.
  if (every && hour === "*" && day === "*" && 60 % Number(every[1] ?? 1) === 0) return { kind: "minutes", every: Number(every[1] ?? 1) };
  if (!/^\d+$/.test(minute)) return { kind: "other" };
  const hours = /^\*(?:\/(\d+))?$/.exec(hour);
  if (hours && day === "*" && 24 % Number(hours[1] ?? 1) === 0) return { kind: "hourly", every: Number(hours[1] ?? 1), minute: Number(minute) };
  const days = daysOf(day);
  if (!/^\d+$/.test(hour) || days === undefined) return { kind: "other" };
  return { kind: "days", days, hour: Number(hour), minute: Number(minute) };
}

function daysOf(field: string): number[] | undefined {
  if (field === "*") return [0, 1, 2, 3, 4, 5, 6];
  const numbers = field.replace(/[a-z]+/g, (name) => `${DAYS.indexOf(name)}`);
  const days = new Set<number>();
  for (const part of numbers.split(",")) {
    const range = /^([0-7])(?:-([0-7]))?$/.exec(part);
    if (!range) return undefined;
    for (let day = Number(range[1]); day <= Number(range[2] ?? range[1]); day++) days.add(day % 7);
  }
  return days.size === 0 ? undefined : [...days].sort();
}
