import { type Context, type Ctx, forbidden, type PiRoamPrincipal, sleep, untilAborted } from "@earendil-works/pi-roam/v1";
import type { WebSocket } from "@earendil-works/pi-roam/v1/server";

/** `names`: what has one id there and another here, as pairs of theirs and ours. */
type Way = { socket: WebSocket; names: readonly (readonly [theirs: string, ours: string])[] };
const ASK_AGAIN = 500;
/** What a page may leave unread before its connection ends: Pi's own server allows a link as much in one message. */
const UNREAD_MAX = 32 * 1024 * 1024;

/** `data` with each first id of `pairs` replaced by its second: ids of one length, so no length in the message changes. */
export function renamed(data: Uint8Array, pairs: Iterable<readonly [string, string]>): Uint8Array {
  const bytes = Buffer.from(data);
  for (const [from, to] of pairs)
    if (from.length === to.length) for (let at = bytes.indexOf(from); at >= 0; at = bytes.indexOf(from, at + to.length)) bytes.write(to, at, "latin1");
  return bytes;
}
const toOurs = (data: Uint8Array, { names }: Way) => renamed(data, names);
const toTheirs = (data: Uint8Array, { names }: Way) =>
  renamed(
    data,
    names.map(([theirs, ours]) => [ours, theirs]),
  );

/** Carries one page's messages to and from another Pi, once `open` finds the way. */
export function tunnel(self: { onLive(run: (ctx: Ctx<PiRoamPrincipal>) => Promise<void>): void }, open: (ctx: Context) => Promise<Way | null>) {
  let way: Way | undefined;
  let over = false;
  let wake = () => {};
  const waiting: Uint8Array[] = [];
  let arrived: Uint8Array[] = [];
  let unread = 0;
  const end = () => {
    over = true;
    wake();
  };
  self.onLive(async (ctx) => {
    try {
      let found = await open(ctx);
      for (; !found; found = await open(ctx)) await sleep(ASK_AGAIN, ctx);
      const { socket } = found;
      way = found;
      socket.on("open", () => {
        for (const message of waiting.splice(0)) socket.send(message);
      });
      socket.on("message", (data: Buffer) => {
        unread += data.length;
        if (unread > UNREAD_MAX) return socket.close();
        arrived.push(toOurs(data, found));
        wake();
      });
      socket.on("close", end);
      socket.on("error", end);
      await untilAborted(ctx);
    } finally {
      way?.socket.close();
      end();
    }
  });
  return {
    async send(data: Uint8Array) {
      if (over) throw forbidden("shared-pis: this Pi is not connected any more");
      // Before the way is known, the only messages are the link's own greeting: they name no place.
      if (way && way.socket.readyState === 1) way.socket.send(toTheirs(data, way));
      else waiting.push(way ? toTheirs(data, way) : data);
      return null;
    },
    async receive() {
      while (!arrived.length) {
        if (over) throw forbidden("shared-pis: this Pi is not connected any more");
        await new Promise<void>((next) => {
          wake = next;
        });
      }
      const messages = arrived;
      arrived = [];
      unread = 0;
      return messages;
    },
  };
}
