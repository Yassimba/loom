import { setTimeout as delay } from 'node:timers/promises';
import { type connect, SignInRequired } from './roam/connection.ts';
import type { Client } from './types.ts';

type Connected = Awaited<ReturnType<typeof connect>>;
/** How Loom finds and reaches Roam. */
export type Roam = {
  discover(signal: AbortSignal): Promise<string>;
  connect(origin: string, lost: () => void): Promise<Connected>;
};

const OFFLINE = 'Roam is out of reach. Loom goes on as soon as it is back.';

/** The connection to Roam, which is made again when it is lost. */
export class Link {
  readonly origin: string;
  readonly #roam: Roam;
  readonly #closing = new AbortController();
  #client: Connected | undefined;
  /** Hears that the connection was lost, and that there is a new one. */
  changed: (state: 'lost' | 'back', why?: string) => void = () => {};

  constructor(origin: string, roam: Roam) {
    this.origin = origin;
    this.#roam = roam;
  }

  /** Throws while Roam is out of reach. */
  get client(): Client {
    if (!this.#client) throw Error(OFFLINE);
    return this.#client;
  }

  get online() {
    return !!this.#client;
  }

  get closing(): AbortSignal {
    return this.#closing.signal;
  }

  async open() {
    this.#client = await this.#roam.connect(this.origin, () => this.lost());
  }

  /** Lets go of a connection that no longer answers, and looks for a new one. */
  lost(why?: string) {
    if (this.closing.aborted || !this.#client) return;
    this.#client.close();
    this.#client = undefined;
    this.changed('lost', why);
    void this.#reconnect();
  }

  async #reconnect() {
    for (let wait = 500; !this.closing.aborted; wait = Math.min(wait * 2, 10_000)) {
      await delay(wait, undefined, { ref: false });
      try {
        const origin = await this.#roam.discover(this.closing);
        if (this.closing.aborted) return;
        if (origin !== this.origin)
          return this.changed('lost', 'Roam runs at another address now. Start loom again.');
        await this.open();
        if (this.closing.aborted) return this.close();
        return this.changed('back');
      } catch (error) {
        if (error instanceof SignInRequired) return this.changed('lost', error.message);
      }
    }
  }

  close() {
    this.#closing.abort();
    this.#client?.close();
    this.#client = undefined;
  }
}
