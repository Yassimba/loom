// Linear window pacing, exhaustion estimates, and calendar-month duration calculations
// (see `KINTSUGI-LICENSE.txt`).

import type { UsageWindow } from "./contract.ts";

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

export type UsageWindowTiming =
  | {
      readonly state: "unknown";
      readonly startsAt: null;
      readonly elapsedPercent: null;
      readonly paceDifferencePoints: null;
      readonly paceDifferenceSeconds: null;
    }
  | {
      readonly startsAt: string;
      readonly elapsedPercent: number;
      readonly state: "not-started" | "active" | "reset-due";
      readonly paceDifferencePoints: number | null;
      readonly paceDifferenceSeconds: number | null;
    };

const UNKNOWN_TIMING: UsageWindowTiming = {
  state: "unknown",
  startsAt: null,
  elapsedPercent: null,
  paceDifferencePoints: null,
  paceDifferenceSeconds: null,
};

/** Whether an Anthropic account goes on past its limits for money, as its usage says it. */
export const EXTRA_USAGE_ON = { label: "Extra usage", value: "On" } as const;
export const EXTRA_USAGE_OFF = { label: "Extra usage", value: "Off" } as const;

/** Parses external ISO-8601 reset timestamps without local-time or rolled-calendar guesses. */
export function parseSubscriptionUsageDate(value: string | undefined | null, invalidMessage: string): Date | null {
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

/** Linear pacing reference comparing reported consumption against elapsed window time. */
export function usageWindowTiming(window: UsageWindow, at: Date): UsageWindowTiming {
  if (window.resetsAt === null || window.durationSeconds === null) return UNKNOWN_TIMING;
  const reset = new Date(window.resetsAt).getTime();
  const duration = window.durationSeconds * 1000;
  const start = reset - duration;
  if (duration <= 0 || !Number.isFinite(new Date(start).getTime())) return UNKNOWN_TIMING;
  const elapsedPercent = Math.max(0, Math.min(100, ((at.getTime() - start) / duration) * 100));
  const state = at.getTime() < start ? "not-started" : at.getTime() >= reset ? "reset-due" : "active";
  const paceDifferencePoints = state === "active" ? window.usedPercent - elapsedPercent : null;
  const scheduleDistance = paceDifferencePoints === null ? null : (paceDifferencePoints / 100) * window.durationSeconds;
  return {
    startsAt: new Date(start).toISOString(),
    elapsedPercent,
    state,
    paceDifferencePoints,
    paceDifferenceSeconds: scheduleDistance !== null && Number.isFinite(scheduleDistance) ? scheduleDistance : null,
  };
}

export interface PacedUsageWindow {
  readonly reported: UsageWindow;
  readonly timing: UsageWindowTiming;
}

/** Forecast at the average consumption rate since this window began (`Infinity` = not before reset). */
export function estimatedTimeToHitLimitSeconds({ reported, timing }: PacedUsageWindow): number {
  if (timing.state !== "active" || reported.durationSeconds === null) return Number.POSITIVE_INFINITY;
  if (reported.usedPercent >= 100) return 0;
  if (reported.usedPercent === 0 || timing.elapsedPercent === 0) return Number.POSITIVE_INFINITY;
  if (reported.usedPercent <= timing.elapsedPercent) return Number.POSITIVE_INFINITY;
  const elapsedSeconds = (timing.elapsedPercent / 100) * reported.durationSeconds;
  return ((100 - reported.usedPercent) / reported.usedPercent) * elapsedSeconds;
}

/** Selects the active window with the shortest projected time to exhaustion (ties prefer higher usage). */
export function selectPacingWindow(windows: readonly PacedUsageWindow[]): PacedUsageWindow | undefined {
  const active = windows.filter((w) => w.timing.state === "active");
  const used = active.filter((w) => w.reported.usedPercent > 0);
  if (used.length === 0) return active.find((w) => w.reported.meteredFeature === null) ?? active[0];
  return used.reduce((selected, candidate) => {
    const est = estimatedTimeToHitLimitSeconds(candidate);
    const selEst = estimatedTimeToHitLimitSeconds(selected);
    return est < selEst || (est === selEst && candidate.reported.usedPercent > selected.reported.usedPercent) ? candidate : selected;
  });
}

/** Infers the preceding calendar-month length for monthly resets without an explicit start timestamp. */
export function monthlyDurationSeconds(reset: Date | null): number | null {
  if (!reset) return null;
  const start = new Date(reset);
  start.setUTCDate(1);
  start.setUTCMonth(start.getUTCMonth() - 1);
  const lastDay = new Date(start);
  lastDay.setUTCMonth(lastDay.getUTCMonth() + 1, 0);
  start.setUTCDate(Math.min(reset.getUTCDate(), lastDay.getUTCDate()));
  return (reset.getTime() - start.getTime()) / 1000;
}
