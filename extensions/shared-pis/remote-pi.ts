import { type Context, forbidden, type Host, type PiRoamPrincipal, reportError, sleep, untilAborted, withAbortSignal } from "@earendil-works/pi-roam/v1";
import type { RemoteSession, SharedPi } from "./contract.ts";
import type { Connection, Door, ListedPi } from "./radius.ts";
import { followSessions, ownerOf, type Place, personOn, type RepoReads, readRepos, readSession, searchMessages, sessionsOf } from "./remote.ts";
import { withRepos } from "./repo.ts";

/** What is known of a shared Pi. `claims`: the places it says it has, without those of this Pi (see `undisputed`). */
export type PiState = SharedPi & { claims: readonly string[] };

/** What a shared Pi needs around it. */
type Around = {
  enter(pi: ListedPi, ctx: Context): Promise<Door>;
  /** Which of `places` are this Pi's own, archived or not. */
  here(places: string[], ctx: Context): Promise<ReadonlySet<string>>;
  /** Runs beside each connection; `ctx` ends with it. */
  connected(host: Host<PiRoamPrincipal>, ctx: Context): Promise<void>;
  /** `state` is another one now. */
  changed(): void;
};

type Open = Omit<RepoReads, "said"> & {
  host: Host<PiRoamPrincipal>;
  person: string;
  sessions: readonly RemoteSession[];
  asking: Promise<void>;
  owner?: Promise<void>;
};

/** The pause before a lost Pi is tried again: it doubles from the first to the last. */
const FIRST_WAIT = 5_000;
const LAST_WAIT = 300_000;

/** One Pi that someone shares: kept connected while it is on, and signed out of when it is not shared any more. */
export class RemotePi {
  state: PiState;
  #listed: ListedPi;
  readonly #around: Around;
  #stop: AbortController | undefined;
  /** One connection at a time: the next waits until the one before is signed out. */
  #kept: Promise<void> = Promise.resolve();
  #wait = FIRST_WAIT;
  /** The sign-in not ended yet: one that could not be ended is used again. */
  #token: string | undefined;
  #open: Open | undefined;
  #root: string | undefined;
  /** What the folders of its sessions said of their repositories. */
  #said: RepoReads["said"] = new Map();

  constructor(listed: ListedPi, around: Around) {
    this.#listed = listed;
    this.#around = around;
    this.state = unknown(listed);
  }

  /** Takes what Radius says of it now. Whoever calls this or `unlisted` reads `state` after it: they don't tell `changed`. */
  listed(listed: ListedPi, ctx: Context) {
    this.#listed = listed;
    if (listed.status === "offline") {
      this.#stop?.abort();
      this.#stop = undefined;
      this.state = { ...this.state, status: "offline" };
    } else if (!this.#stop) {
      this.#stop = new AbortController();
      const shared = withAbortSignal(this.#stop.signal, ctx);
      this.state = { ...this.state, status: "connecting" };
      this.#kept = this.#kept.then(() => this.#keep(shared)).catch((error) => reportError("shared-pis: lost a connection", error, ctx));
    }
  }

  /** It is not shared any more. Only a sign-in that can't be ended now is kept, for when it is shared again. */
  unlisted() {
    this.#stop?.abort();
    this.#stop = undefined;
    this.#root = undefined;
    this.#said = new Map();
    this.state = unknown(this.#listed);
  }

  /** Settles once the repositories of its sessions are asked for. */
  get reposAsked() {
    return this.#open?.asking;
  }

  /** A way in for one more connection, while there is one. */
  async way(ctx: Context) {
    const [person, token, root] = [this.#open?.person, this.#token, this.#root];
    if (!person || !token || !root) return null;
    const { origin, cookie } = await this.#around.enter(this.#listed, ctx);
    return { origin, cookie, token, root, person };
  }

  async search(query: string, limit: number, ctx: Context) {
    if (!this.#open) throw Error(this.state.status);
    return searchMessages(this.#open.host, query, limit, ctx);
  }

  async read(args: Parameters<typeof readSession>[1], ctx: Context) {
    if (!this.#open) throw notOnline(this.state.pi);
    return readSession(this.#open.host, args, this.#open.mains, ctx);
  }

  #set(change: Partial<PiState>) {
    this.state = { ...this.state, ...change };
    this.#around.changed();
  }

  async #keep(ctx: Context) {
    let door: Door | undefined;
    for (this.#wait = FIRST_WAIT; !ended(ctx); this.#wait = Math.min(this.#wait * 2, LAST_WAIT)) {
      try {
        door = await this.#around.enter(this.#listed, ctx);
        this.#token ??= await door.signIn();
        await this.#visit(await door.connect(this.#token, ctx), ctx);
      } catch (error) {
        if (ended(ctx)) break;
        console.warn(`shared-pis: can't connect to ${this.#listed.name ?? this.state.pi}: ${error instanceof Error ? error.message : error}`);
        // The sign-in may be what failed.
        await this.#signOut(door);
      }
      if (ended(ctx)) break;
      this.#set({ status: "failed" });
      await sleep(this.#wait, ctx).catch(() => {});
    }
    await this.#signOut(door);
  }

  async #signOut(door: Door | undefined) {
    if (door && this.#token && (await door.signOut(this.#token))) this.#token = undefined;
  }

  /** Follows its sessions until the connection is lost, or `shared` ends. */
  async #visit({ host, closed, close }: Connection, shared: Context) {
    const lost = new AbortController();
    const ctx = withAbortSignal(lost.signal, shared);
    try {
      const open: Open = { host, person: await personOn(host, ctx), mains: new Map(), askedAt: new Map(), sessions: [], asking: Promise.resolve() };
      this.#open = open;
      this.#around.connected(host, ctx).catch((error) => {
        if (!ended(ctx)) reportError("shared-pis: can't go on beside a connection", error, ctx);
      });
      // One after the other: an older list must not come last.
      let shown = Promise.resolve();
      const show = (rows: readonly Place[]) => {
        shown = shown
          .then(() => this.#show(rows, open, ctx))
          .catch((error) => {
            if (!ended(ctx)) reportError("shared-pis: can't read the list of sessions", error, ctx);
          });
      };
      await followSessions(host, Promise.race([closed, untilAborted(ctx)]), show, ctx);
    } finally {
      lost.abort();
      this.#open = undefined;
      close();
    }
  }

  async #show(rows: readonly Place[], open: Open, ctx: Context) {
    const places = [...new Set(rows.flatMap(({ path }) => path.slice(1).map(({ workspace }) => workspace)))];
    const here = await this.#around.here(places, ctx);
    if (ended(ctx)) return;
    this.#wait = FIRST_WAIT;
    this.#root = rows[0]?.path[0]?.workspace ?? this.#root;
    open.sessions = sessionsOf(rows);
    const showSessions = () => this.#set({ status: "online", sessions: withRepos(open.sessions, this.#said) });
    this.state = { ...this.state, claims: places.filter((place) => !here.has(place)) };
    showSessions();
    open.asking = open.asking
      .then(async () => {
        const ids = open.sessions.map(({ session }) => session);
        await readRepos(open.host, ids, { ...open, said: this.#said }, ctx);
        if (!ended(ctx)) showSessions();
      })
      .catch((error) => reportError("shared-pis: can't read the repositories", error, ctx));
    const [first] = open.sessions;
    if (first)
      open.owner ??= ownerOf(open.host, first.session, ctx).then(
        (owner) => {
          if (owner && !ended(ctx)) this.#set({ owner });
        },
        () => {},
      );
  }
}

const unknown = ({ server, name }: ListedPi): PiState => ({ pi: server, owner: name ?? server, status: "connecting", sessions: [], claims: [] });
const ended = (ctx: Context) => ctx.abortSignal?.aborted === true;
/** Why an agent can't read a Pi now. */
export const notOnline = (pi: string) => forbidden(`Pi "${pi}" is not online. Call the list tool to see which Pis are.`);
