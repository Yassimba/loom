// Server objects a component test answers itself, on the page `componentPage` opened: what a real server can't be made to
// say on demand (a machine's load, a provider's limits, GitHub's answers). A second host in the page serves them, and the
// page takes those contracts from it; every other one is the case's real server's.
import {
  type Contract,
  BACKGROUND_CONTEXT as context,
  createHost,
  defineFacet,
  type FacetHost,
  type JsonValue,
  memoryLinkPair,
  type PiRoamPrincipal,
  type Preference,
  Server,
  Session,
  type SessionId,
  type Watchable,
  type Writable,
} from "@earendil-works/pi-roam/v1";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";

type Serve = (host: FacetHost<PiRoamPrincipal>) => void;
type Address = ReturnType<typeof Server> | ReturnType<typeof Session>;
/** The params that say which session's worker has an object. */
type Params = { readonly session?: SessionId };

/** Objects of `Types` that `serve` serves, in the place of the server's: call it before the first `render`. */
export function standInFor(page: ComponentPage, Types: readonly Contract[], serve: Serve): Promise<void> {
  return takeOver(page, Server({}), Types, serve, () => true);
}

/** `standInFor`, for what `session`'s worker serves. */
export function standInForSession(page: ComponentPage, session: SessionId, Types: readonly Contract[], serve: Serve): Promise<void> {
  return takeOver(page, Session({ session }), Types, serve, (params) => params.session === session);
}

async function takeOver(page: ComponentPage, address: Address, Types: readonly Contract[], serve: Serve, mine: (params: Params) => boolean): Promise<void> {
  const server = createHost<PiRoamPrincipal>({ address, principal: { kind: "server" }, onError: reportError });
  const client = createHost<PiRoamPrincipal>({ onError: reportError });
  const [up, down] = memoryLinkPair();
  client.connect(up, { principal: { kind: "server" } }, context);
  server.connect(down, { principal: { kind: "person", person: page.person, name: page.name } }, context);
  const { failed } = await server.load([{ name: "stand-ins", facet: defineFacet(serve) }], context);
  if (failed.length > 0) throw failed[0]!.error;
  await client.load([], context);

  const { host } = page;
  const names = new Set(Types.map((Type) => Type.name));
  const hold = host.hold.bind(host);
  const get = host.get.bind(host);
  Object.assign(host, {
    hold: (...args: Parameters<typeof hold>) => (names.has(args[0].name) && mine(args[1]) ? client.hold(...args) : hold(...args)),
    get: (...args: Parameters<typeof get>) => (names.has(args[0].name) && mine(args[1]) ? client.get(...args) : get(...args)),
  });
}

/** What `settable` needs of the object that shows it. */
type Self = {
  writable<T>(initial: T): Writable<T>;
  derive<T, R extends JsonValue>(sources: readonly [Writable<T>], compute: (values: readonly [T]) => R): Watchable<R>;
};

/** A value the test changes, shown live by each object that serves its `on(self)`. */
export function settable<T extends JsonValue>(initial: T) {
  const shown = new Set<Writable<T>>();
  let value = initial;
  return {
    get value() {
      return value;
    },
    set: (next: T) => {
      value = next;
      for (const each of shown) each.set(next);
    },
    on: (own: Self) => {
      const live = own.writable(value);
      shown.add(live);
      return own.derive([live], ([now]) => now);
    },
  };
}

/** Sets the page's person's preference, as their Settings would. */
export async function prefer<T extends JsonValue>(page: ComponentPage, preference: Pick<Preference<T>, "name" | "version">, value: T): Promise<void> {
  // SAFETY: a preference's name is its key.
  const mine = await page.host.get(MyPreferences, { key: preference.name as never }, context);
  try {
    await mine.set({ version: preference.version, value }, context);
  } finally {
    mine.release();
  }
}
