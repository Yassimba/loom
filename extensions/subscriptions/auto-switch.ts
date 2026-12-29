import { bool, type FacetHost, method, obj, type PiRoamPrincipal, str } from "@earendil-works/pi-roam/v1";
import { subscriptionsPlugin } from "./plugin.ts";

/** Whether chats go on with another Claude account at a limit. It checks no caller: `server.ts` does. */
export const AutoSwitch = subscriptionsPlugin.local("auto-switch", {
  version: 1,
  params: {},
  members: {
    on: method(obj({}), bool()),
    set: method(obj({ on: bool() })),
  },
});

/** A row for each provider it is on for. */
const SwitchedOn = subscriptionsPlugin.table("auto-switch", { version: 1, columns: { provider: str() }, key: ["provider"] });
const CLAUDE = { provider: "anthropic" };

export function serveAutoSwitch(host: FacetHost<PiRoamPrincipal>): void {
  host.serve(AutoSwitch, (_params, self) => {
    const rows = self.table(SwitchedOn);
    return {
      on: (_args, ctx) => self.tx(async (tx) => (await tx.get(rows, CLAUDE)) !== undefined, ctx),
      set: ({ on }, ctx) =>
        self.tx(async (tx) => {
          if (on) tx.put(rows, CLAUDE);
          else tx.delete(rows, CLAUDE);
          return null;
        }, ctx),
    };
  });
}
