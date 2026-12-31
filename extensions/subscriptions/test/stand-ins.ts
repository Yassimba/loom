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
type Params = { readonly session?: SessionId };

export function standInFor(page: ComponentPage, Types: readonly Contract[], serve: Serve): Promise<void> {
  return takeOver(page, Server({}), Types, serve, () => true);
}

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

type Self = {
  writable<T>(initial: T): Writable<T>;
  derive<T, R extends JsonValue>(sources: readonly [Writable<T>], compute: (values: readonly [T]) => R): Watchable<R>;
};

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

export async function prefer<T extends JsonValue>(page: ComponentPage, preference: Pick<Preference<T>, "name" | "version">, value: T): Promise<void> {
  const mine = await page.host.get(MyPreferences, { key: preference.name as never }, context);
  try {
    await mine.set({ version: preference.version, value }, context);
  } finally {
    mine.release();
  }
}
