import { type Context, forbidden, type Host, type PiRoamPrincipal, reportError, untilAborted, withAbortSignal } from "@earendil-works/pi-roam/v1";
import type { RemoteSession, SharedPi } from "./contract.ts";
import { within } from "./looks.ts";
import type { Connection, Door, ListedPi } from "./radius.ts";
import { followSessions, ownerOf, type Place, personOn, type RepoReads, readRepos, readSession, searchMessages, sessionsOf } from "./remote.ts";
import { withRepos } from "./repo.ts";

export type PiState = SharedPi & { claims: readonly string[] };

type Around = {
  enter(pi: ListedPi, ctx: Context): Promise<Door>;
  here(places: string[], ctx: Context): Promise<ReadonlySet<string>>;
  connected(host: Host<PiRoamPrincipal>, ctx: Context): Promise<void>;
  changed(): void;
};

type Open = Omit<RepoReads, "said"> & {
  host: Host<PiRoamPrincipal>;
  person: string;
  sessions: readonly RemoteSession[];
  asking: Promise<void>;
  owner?: Promise<void>;
};

const FIRST_WAIT = 5_000;
const LAST_WAIT = 300_000;

export class RemotePi {
  state: PiState;
  #listed: ListedPi;
  readonly #around: Around;
  #stop: AbortController | undefined;
  #kept: Promise<void> = Promise.resolve();
  #wait = FIRST_WAIT;
  #again = Promise.withResolvers<void>();
  #token: string | undefined;
  #open: Open | undefined;
  #root: string | undefined;
  #said: RepoReads["said"] = new Map();

  constructor(listed: ListedPi, around: Around) {
    this.#listed = listed;
    this.#around = around;
    this.state = unknown(listed);
  }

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
      this.#kept = this.#kept.then(() => this.#keep(shared)).catch((error) => reportError("shared-pis: connection lost", error, ctx));
    }
  }

  unlisted() {
    this.#stop?.abort();
    this.#stop = undefined;
    this.#root = undefined;
    this.#said = new Map();
    this.state = unknown(this.#listed);
  }

  /** Tries a lost connection again now, instead of at the end of its wait. */
  retry() {
    if (this.#open) return;
    this.#wait = FIRST_WAIT;
    this.#again.resolve();
  }

  get reposAsked() {
    return this.#open?.asking;
  }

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
      this.#again = Promise.withResolvers();
      try {
        door = await this.#around.enter(this.#listed, ctx);
        this.#token ??= await door.signIn();
        await this.#visit(await door.connect(this.#token, ctx), ctx);
      } catch (error) {
        if (ended(ctx)) break;
        this.#set({ status: "failed" });
        console.warn(`shared-pis: can't connect to ${this.#listed.name ?? this.state.pi}: ${error instanceof Error ? error.message : error}`);
        await this.#signOut(door);
      }
      if (ended(ctx)) break;
      this.#set({ status: "failed" });
      await within(this.#wait, () => this.#again.promise, ctx).catch(() => {});
    }
    await this.#signOut(door);
  }

  async #signOut(door: Door | undefined) {
    if (door && this.#token && (await door.signOut(this.#token))) this.#token = undefined;
  }

  async #visit({ host, closed, close }: Connection, shared: Context) {
    const lost = new AbortController();
    const ctx = withAbortSignal(lost.signal, shared);
    try {
      const open: Open = { host, person: await personOn(host, ctx), mains: new Map(), askedAt: new Map(), sessions: [], asking: Promise.resolve() };
      this.#open = open;
      this.#around.connected(host, ctx).catch((error) => {
        if (!ended(ctx)) reportError("shared-pis: can't copy tags to the Inbox", error, ctx);
      });
      let shown = Promise.resolve();
      const show = (rows: readonly Place[]) => {
        shown = shown
          .then(() => this.#show(rows, open, ctx))
          .catch((error) => {
            if (!ended(ctx)) reportError("shared-pis: can't list the sessions", error, ctx);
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
export const notOnline = (pi: string) => forbidden(`Pi "${pi}" is not online. Use the list tool to see which are.`);
