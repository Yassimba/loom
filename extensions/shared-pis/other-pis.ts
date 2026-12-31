import {
  type Contract,
  createHost,
  BACKGROUND_CONTEXT as ctx,
  type Host,
  MyMarks,
  type PiRoamPrincipal,
  type WebSocketLike,
  webSocketLink,
} from "@earendil-works/pi-roam/v1";
import { useAction, useHeld, useHost } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useEffectEvent } from "react";
import { SharedPis, Tunnel } from "./contract.ts";
import { sharedPis as plugin } from "./plugin.ts";
import { type Places, piIn, placesNow } from "./shared-session.ts";

type PageHost = Host<PiRoamPrincipal>;
type Hold = (Type: Contract, params: unknown, ...rest: unknown[]) => object;

const KEPT = plugin.id("places");
/** Stored on the page, because a plugin update reloads this script while open views keep using the old hosts. */
type State = { places: Places; readonly hosts: Map<string, PageHost>; routed: boolean };
const page = globalThis as unknown as Record<symbol, State | undefined>;
const STATE = Symbol.for(plugin.id("state"));
page[STATE] ??= { places: keptPlaces(), hosts: new Map(), routed: false };
const state: State = page[STATE];
const { hosts } = state;
for (const pi of new Set(Object.values(state.places))) void hostOf(pi);

function keptPlaces(): Places {
  try {
    return JSON.parse(localStorage.getItem(KEPT) ?? "{}");
  } catch {
    return {};
  }
}

async function hostOf(pi: string): Promise<PageHost> {
  const found = hosts.get(pi);
  if (found) return found;
  const host = createHost<PiRoamPrincipal>({ onError: () => {} });
  await host.load([], ctx);
  if (!hosts.has(pi)) hosts.set(pi, host);
  return hosts.get(pi) ?? host;
}

function route(host: PageHost) {
  if (state.routed) return;
  state.routed = true;
  const own = host as unknown as { hold: Hold; get: Hold };
  for (const name of ["hold", "get"] as const) {
    const ask = own[name].bind(host);
    own[name] = (Type, params, ...rest) => {
      const pi = Type.kind === "remote" ? piIn(params, state.places) : undefined;
      const other = pi === undefined ? undefined : (hosts.get(pi) as unknown as typeof own | undefined);
      if (other) return other[name](Type, params, ...rest);
      const ref = ask(Type, params, ...rest);
      return name === "hold" && Type.name === MyMarks.name ? marks(ref as Marks) : ref;
    };
  }
}

type Marks = { set(args: unknown, context: unknown): Promise<unknown> };
/** Marks name their workspace only when set, so pick the Pi at that moment. */
function marks(ref: Marks): object {
  return new Proxy(ref, {
    get(target, key) {
      if (key === "set")
        return async (args: unknown, context: never) => {
          const pi = piIn(args, state.places);
          const other = pi === undefined ? undefined : hosts.get(pi);
          if (!other) return target.set(args, context);
          const theirs = await other.get(MyMarks, {}, context);
          return theirs.set(args as never, context).finally(() => theirs.release());
        };
      const value = Reflect.get(target, key, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

const RETRY = 1_000;
const RETRY_MAX = 30_000;
function keep(local: PageHost, pi: string): () => void {
  let stopped = false;
  let close = () => {};
  void (async () => {
    const host = await hostOf(pi);
    for (let wait = RETRY; !stopped; wait = Math.min(wait * 2, RETRY_MAX)) {
      const started = Date.now();
      await new Promise<void>((closed) => {
        const { socket, end } = through(local, pi, closed);
        close = end;
        host.connect(webSocketLink(socket), { principal: { kind: "server" } }, ctx);
      });
      if (Date.now() - started > RETRY_MAX) wait = RETRY;
      if (!stopped) await new Promise((next) => setTimeout(next, wait));
    }
  })();
  return () => {
    stopped = true;
    close();
  };
}

function through(local: PageHost, pi: string, closed: () => void) {
  const tunnel = local.get(Tunnel, { pi, page: crypto.randomUUID() }, ctx);
  const events = new EventTarget();
  const end = () => {
    if (socket.readyState === 3) return;
    socket.readyState = 3;
    void tunnel.then((open) => open.release()).catch(() => {});
    events.dispatchEvent(new Event("close"));
    closed();
  };
  const socket = {
    readyState: 1,
    binaryType: "arraybuffer",
    send: (data: Uint8Array) => {
      const message = data.slice();
      void tunnel.then((open) => open.send(message, ctx)).catch(end);
    },
    close: end,
    addEventListener: events.addEventListener.bind(events),
    removeEventListener: events.removeEventListener.bind(events),
  };
  void (async () => {
    const open = await tunnel;
    while (socket.readyState === 1)
      for (const data of await open.receive(ctx)) events.dispatchEvent(new MessageEvent("message", { data: data.slice().buffer }));
  })().catch(end);
  return { socket: socket as unknown as WebSocketLike, end };
}

const READ = ["pis", "places"] as const;
export function OtherPis() {
  const host = useHost() as PageHost;
  route(host);
  const held = useHeld(SharedPis, {}, READ);
  const data = held.kind === "ready" ? held.held.data : undefined;
  const { overlap } = useAction();
  const look = useEffectEvent(() => {
    if (held.kind === "ready" && document.visibilityState === "visible") void overlap((ctx) => held.held.plain.look(ctx));
  });
  const ready = held.kind === "ready";
  useEffect(() => {
    if (!ready) return;
    look();
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  }, [ready]);
  const now = data?.places;
  const pis = data?.pis;
  if (now && pis) state.places = placesNow(state.places, now, pis);
  const kept = JSON.stringify(state.places);
  useEffect(() => localStorage.setItem(KEPT, kept), [kept]);
  const open = data ? [...new Set(Object.values(state.places))].sort().join(" ") : "";
  useEffect(() => {
    const stops = open.split(" ").flatMap((pi) => (pi ? [keep(host, pi)] : []));
    return () => {
      for (const stop of stops) stop();
    };
  }, [host, open]);
  return null;
}
