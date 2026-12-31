import { setTimeout as sleep } from "node:timers/promises";
import { PAUSE_MS } from "./history.ts";

/** The library answers from memory when it is asked again within half a second. */
const BASELINE_MS = 600;

type Measure<T> = () => Promise<T>;

/**
 * Measures once for everyone who asks, and again when the last value is older than `maxAge`. A measurement that `compares`
 * with its previous one would answer with an average over a whole pause: after a pause it takes a new baseline first.
 */
export function shared<T>(measure: Measure<T>, { compares }: { readonly compares: boolean }): (maxAge: number) => Promise<T> {
  let last: { readonly at: number; readonly value: T } | undefined;
  let running: Promise<T> | undefined;
  const age = () => (last === undefined ? Number.POSITIVE_INFINITY : performance.now() - last.at);
  const run = async () => {
    if (compares && age() > PAUSE_MS) {
      await measure();
      await sleep(BASELINE_MS);
    }
    const value = await measure();
    last = { at: performance.now(), value };
    return value;
  };
  return async (maxAge) => {
    if (last !== undefined && age() < maxAge) return last.value;
    running ??= run().finally(() => {
      running = undefined;
    });
    return running;
  };
}
