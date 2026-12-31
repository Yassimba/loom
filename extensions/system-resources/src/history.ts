import type { Reading } from "../contract.ts";

/** Without a page nothing measures. After this long, a new reading does not belong to the same line. */
export const PAUSE_MS = 15_000;
/** Three minutes, at the pace of the page. */
export const KEPT = 60;
/** Bytes per second. Below this peak the line stays low, so that background chatter does not look like a download. */
const QUIET = 100_000;

export function remember(known: readonly Reading[], now: Reading): Reading[] {
  const last = known.at(-1);
  if (last === undefined || now.at - last.at > PAUSE_MS) return [now];
  // Two pages that ask at once share a measurement: the later answer replaces the earlier one.
  return [...(now.at === last.at ? known.slice(0, -1) : known), now].slice(-KEPT);
}

/** Downloads as percentages of the fastest one. */
export function downloads(readings: readonly Reading[]): number[] {
  const speeds = readings.map(({ network }) => network?.down ?? 0);
  const peak = Math.max(QUIET, ...speeds);
  return speeds.map((speed) => (speed / peak) * 100);
}
