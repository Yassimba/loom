import { createHost, BACKGROUND_CONTEXT as ctx, type PiRoamPrincipal, type WebSocketLike, webSocketLink } from "@earendil-works/pi-roam/v1";
import { useAction, useHeld, useHost } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useEffectEvent } from "react";
import { SharedPis, Tunnel } from "./contract.ts";
import { sharedPis as plugin } from "./plugin.ts";
import { type PageHost, type Routes, route } from "./route.ts";
import { type Places, placesNow } from "./shared-session.ts";

const KEPT = plugin.id("places");
const page = globalThis as unknown as Record<symbol, Routes | undefined>;
const STATE = Symbol.for(plugin.id("state"));
page[STATE] ??= { places: keptPlaces(), hosts: new Map(), routed: false };
const state: Routes = page[STATE];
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
  route(host, state);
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
