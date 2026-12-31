// Receives webhook calls from the internet on a separate port. Radius makes only that port public, so nobody outside
// can reach Pi or its sign-in page.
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

/** Reuse the same port. A new port gets a new address, and the services that call would still use the old one. */
const Ports = plugin.table("door", { version: 1, columns: { door: str(), port: int() }, key: ["door"] });
const DOOR = { door: "webhooks" };
const RETRY_MS = 2_000;

export const Door = plugin.local("door", {
  version: 1,
  params: {},
  members: {
    open: method(obj({ session: SessionId }), nul()),
    tidy: method(obj({}), nul()),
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
          if (tries === 5) reportError(`automations: can't receive webhooks on port ${kept}`, error, ctx);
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
        // Settings shows who opened the port. Conversation "1" is the session's main agent.
        const opened = { kind: "agent", session, conversation: "1" as ConversationKey } as const;
        try {
          await carrier()?.open(machine(), { port: await taking.promise, name: "Automations: webhooks", public: true, opened }, ctx);
          await tidy(ctx);
        } catch (error) {
          // "invalid": not signed in to Radius, or remote access is off. The page then says that the address only works nearby.
          if (!isChordError(error, "invalid")) reportError("automations: can't make webhooks reachable from the internet", error, ctx);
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
const DELIVERY = ["x-github-delivery", "x-gitlab-event-uuid", "webhook-id", "idempotency-key"];

export const EXAMPLE = "x-automation-example";

export async function receive(
  { hook, body, header }: Call,
  called: (args: { hook: string; event: string; from: "webhook" | "example" | "ping"; delivery?: string }) => Promise<{ answer: string }>,
): Promise<Answer> {
  const delivery = DELIVERY.map(header).find((value) => value);
  const kind = header("x-github-event") ?? header("x-gitlab-event") ?? "";
  const from = header("x-github-event") === "ping" ? "ping" : header(EXAMPLE) === undefined ? "webhook" : "example";
  const { answer } = await called({ hook, event: body || "{}", from, ...(delivery ? { delivery: `${kind}:${delivery}` } : {}) });
  return { status: STATUS[answer] ?? 500, answer };
}
