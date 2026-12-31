import { type Context, sleep, withAbortSignal } from "@earendil-works/pi-roam/v1";

/** Radius doesn't tell us when someone else shares a Pi or comes back online, so look by itself now and then. */
const LOOK_AGAIN = 300_000;
const AFTER_FAILURE = 60_000;

/** Waits for `run`, but no longer than `ms`. */
export async function within(ms: number, run: (ctx: Context) => Promise<unknown>, ctx: Context): Promise<void> {
  const over = new AbortController();
  const limited = withAbortSignal(over.signal, ctx);
  try {
    await Promise.race([run(limited), sleep(ms, limited)]);
  } finally {
    over.abort();
  }
}

/** Decides when to look which Pis are shared: one look at a time, and at once when asked. */
export class Looks {
  #asked = Promise.withResolvers<void>();
  #next = Promise.withResolvers<void>();
  /** Settles after the first look, also a failed one. */
  readonly first = this.#next.promise;

  /** Settles after a look that started after this call. */
  now(): Promise<void> {
    this.#asked.resolve();
    return this.#next.promise;
  }

  async run(look: (ctx: Context) => Promise<void>, ctx: Context): Promise<never> {
    for (;;) {
      const done = this.#next;
      this.#next = Promise.withResolvers();
      this.#asked = Promise.withResolvers();
      const asked = this.#asked.promise;
      let rest = LOOK_AGAIN;
      try {
        await look(ctx);
      } catch (error) {
        rest = AFTER_FAILURE;
        if (!ctx.abortSignal?.aborted) console.warn(`shared-pis: can't get the shared Pis from Radius: ${error instanceof Error ? error.message : error}`);
      }
      done.resolve();
      await within(rest, () => asked, ctx);
    }
  }
}
