import { setTimeout as delay } from 'node:timers/promises';
import { type connect, SignInRequired } from './roam/connection.ts';
import type { Client } from './types.ts';

type Connected = Awaited<ReturnType<typeof connect>>;
export type Roam = {
  discover(signal: AbortSignal): Promise<string>;
  connect(origin: string, lost: () => void): Promise<Connected>;
  elsewhere?: string;
  send?(url: string, body: Blob): Promise<Response>;
};

const OFFLINE = 'Cannot reach Pi Roam. Loom reconnects by itself.';

export class Link {
  #origin: string;
  #roam: Roam;
  readonly #closing = new AbortController();
  #client: Connected | undefined;
  changed: (state: 'lost' | 'back', why?: string) => void = () => {};

  constructor(origin: string, roam: Roam) {
    this.#origin = origin;
    this.#roam = roam;
  }

  get origin() {
    return this.#origin;
  }

  get client(): Client {
    if (!this.#client) throw Error(OFFLINE);
    return this.#client;
  }

  get elsewhere() {
    return this.#roam.elsewhere;
  }

  readonly send = (url: string, body: Blob) =>
    this.#roam.send?.(url, body) ??
    fetch(new URL(url, this.origin), { method: 'PUT', body, redirect: 'error' });

  get online() {
    return !!this.#client;
  }

  get closing(): AbortSignal {
    return this.#closing.signal;
  }

  async open() {
    this.#client = await this.#connect(this.#roam, this.#origin);
  }

  async #connect(roam: Roam, origin: string) {
    const client: Connected = await roam.connect(origin, () => {
      if (this.#client === client) this.lost();
    });
    return client;
  }

  async move(roam: Roam, arrive: () => Promise<{ cancelled: boolean }>) {
    const origin = await roam.discover(AbortSignal.timeout(10_000));
    const client = await this.#connect(roam, origin);
    const before = { roam: this.#roam, origin: this.#origin, client: this.#client };
    const be = (now: typeof before) => {
      this.#roam = now.roam;
      this.#origin = now.origin;
      this.#client = now.client;
    };
    be({ roam, origin, client });
    let arrived = false;
    try {
      arrived = !(await arrive()).cancelled;
    } finally {
      if (arrived) before.client?.close();
      else {
        be(before);
        client.close();
        if (!before.client) void this.#reconnect();
      }
    }
    return arrived;
  }

  lost(why?: string) {
    if (this.closing.aborted || !this.#client) return;
    this.#client.close();
    this.#client = undefined;
    this.changed('lost', why);
    void this.#reconnect();
  }

  async #reconnect() {
    const roam = this.#roam;
    const over = () => this.closing.aborted || !!this.#client || this.#roam !== roam;
    for (let wait = 500; !over(); wait = Math.min(wait * 2, 10_000)) {
      await delay(wait, undefined, { ref: false });
      if (over()) return;
      try {
        const origin = await roam.discover(this.closing);
        if (over()) return;
        if (origin !== this.origin)
          return this.changed('lost', 'Its address changed. Start loom again.');
        const client = await this.#connect(roam, origin);
        if (over()) return client.close();
        this.#client = client;
        return this.changed('back');
      } catch (error) {
        if (over()) return;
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
