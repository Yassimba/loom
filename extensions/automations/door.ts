// The way in for webhook calls from the internet. Radius gives a port an address of its own, so the internet reaches a
// server that knows nothing but webhooks, and neither Pi nor its sign-in page.
import {
  type Context,
  type FacetHost,
  int,
  isChordError,
  method,
  nul,
  obj,
  type PiRoamPrincipal,
  reportError,
  SessionId,
  sleep,
  str,
  union,
  untilAborted,
} from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { ForwardCarriers } from "@earendil-works/pi-roam/v1/server/ports";
import { automations as plugin } from "./plugin.ts";
import { type Answer, type Call, listen, webhookServer } from "./src/listener.ts";
import { AutomationStore } from "./store.ts";

/** Kept, because another port would get another address, which the services that call don't know. */
const Ports = plugin.table("door", { version: 1, columns: { door: str(), port: int() }, key: ["door"] });
const DOOR = { door: "webhooks" };
const RETRY_MS = 2_000;

export const Door = plugin.local("door", {
  version: 1,
  params: {},
  members: {
    /** Puts the webhooks on the internet, if this Pi's Radius can now. */
    open: method(obj({ session: SessionId }), nul()),
    /** Takes them off it, once no automation has a webhook. */
    tidy: method(obj({}), nul()),
    /** Where their addresses start on the internet; `null` when they are not on it. */
    origin: method(obj({}), union([str(), nul()])),
  },
});

export function serveDoor(host: FacetHost<PiRoamPrincipal>): void {
  host.serve(Door, (_params, self) => {
    const ports = self.table(Ports);
    const store = self.get(AutomationStore, {});
    const carriers = self.registry(ForwardCarriers);
    const device = self.get(OneThing, { kind: ThisDevice.name });
    const taking = Promise.withResolvers<number>();

    self.onLive(async (ctx) => {
      const kept = (await self.tx((tx) => tx.get(ports, DOOR), ctx))?.port ?? 0;
      const server = webhookServer((call) => receive(call, (args) => store.called(args, ctx)));
      for (let tries = 0; ; tries++) {
        try {
          const port = await listen(server, kept);
          if (port !== kept) await self.tx((tx) => tx.put(ports, { ...DOOR, port }), ctx);
          taking.resolve(port);
          break;
        } catch (error) {
          // The version before this one may still be letting go of it.
          if (tries === 5) reportError(`automations: webhooks can't be taken on port ${kept}`, error, ctx);
          await sleep(RETRY_MS, ctx);
        }
      }
      try {
        await untilAborted(ctx);
      } finally {
        server.close();
        server.closeAllConnections();
      }
    });

    const carrier = () => carriers.value.get(ThisDevice.name)?.value;
    const machine = () => device.thing.value as unknown as MachineId;
    const tidy = async (ctx: Context) => {
      if (await store.hasWebhooks({}, ctx)) return;
      const port = await taking.promise;
      const forward = (await carrier()?.read(machine(), ctx))?.forwards.find((each) => each.port === port);
      if (forward) await carrier()?.close(machine(), forward.forward, ctx);
    };
    return {
      open: async ({ session }, ctx) => {
        // Who opened it, as Settings shows it: a session's first conversation is its agent's.
        const opened = { kind: "agent", session, conversation: "1" as ConversationKey } as const;
        try {
          await carrier()?.open(machine(), { port: await taking.promise, name: "Automations: webhooks", public: true, opened }, ctx);
          // The automation may have been deleted meanwhile.
          await tidy(ctx);
        } catch (error) {
          // Not signed in to Radius, or remote access is off: the address then says that it only works nearby.
          if (!isChordError(error, "invalid")) reportError("automations: webhooks can't be put on the internet", error, ctx);
        }
        return null;
      },
      tidy: async (_args, ctx) => {
        await tidy(ctx);
        return null;
      },
      origin: async (_args, ctx) => {
        const port = await taking.promise;
        const now = await carrier()?.read(machine(), ctx);
        return (now?.status.kind === "ready" && now.forwards.find((each) => each.port === port)?.publicUrl) || null;
      },
    };
  });
}

const STATUS: Record<string, number> = { connected: 200, accepted: 202, unknown: 404, paused: 409, busy: 429 };
/** What senders name a call by, so that one sent twice runs once: GitHub, GitLab, Standard Webhooks, and the common header. */
const DELIVERY = ["x-github-delivery", "x-gitlab-event-uuid", "webhook-id", "idempotency-key"];

/** Marks the call of someone who tries it from Pi. Only a name for the run: a stranger who sends it gets nothing by it. */
export const EXAMPLE = "x-automation-example";

/** Takes a call from anyone: the address itself is the secret. */
export async function receive(
  { hook, body, header }: Call,
  called: (args: { hook: string; event: string; from: "webhook" | "example" | "ping"; delivery?: string }) => Promise<{ answer: string }>,
): Promise<Answer> {
  const delivery = DELIVERY.map(header).find((value) => value);
  const kind = header("x-github-event") ?? header("x-gitlab-event") ?? "";
  // GitHub tries a new webhook with a ping, which is about nothing.
  const from = header("x-github-event") === "ping" ? "ping" : header(EXAMPLE) === undefined ? "webhook" : "example";
  // An empty body is a call too, so the run sees that a webhook started it.
  const { answer } = await called({ hook, event: body || "{}", from, ...(delivery ? { delivery: `${kind}:${delivery}` } : {}) });
  return { status: STATUS[answer] ?? 500, answer };
}
