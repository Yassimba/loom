import { bool, contribute, type FacetHost, obj, type PiRoamPrincipal, type PluginName, reportError, sleep, until } from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { loom } from "./plugin.ts";

const TRIES = 5;

/** Whether a plugin was here once: whoever removes it after that does not get it back. */
const setup = (name: string) =>
  loom.document(name, { version: 1, schema: obj({ done: bool() }), initial: () => ({ done: false }), persist: true, checkpointWhen: () => true });

/** Plugins of others that Loom counts on: Threads groups sessions, Pager notifies people of what is in their Inbox. */
const COMMUNITY = [
  { name: "dbachelder.threads", source: "git:github.com/dbachelder/pi-roam-threads", setup: setup("threads-setup") },
  { name: "aisroilov.pager", source: "git:github.com/IsroilovA/pi-roam-pager", setup: setup("pager-setup") },
];

/**
 * Installs each as a plugin source of its own, so it updates from its author's repository.
 * Roam looks for a source's plugins before it installs packages, so Loom cannot list them as dependencies.
 */
export function installCommunity(host: FacetHost<PiRoamPrincipal>) {
  contribute(host, loom.id("community"), (self) => {
    const missing = COMMUNITY.map((plugin) => ({ ...plugin, setup: self.document(plugin.setup) }));
    const runtime = self.registry(ServerRuntime);
    const listing = self.follow((observer, ctx) => runtime.value.plugins.sources.listed(observer, ctx));
    self.onLive(async (ctx) => {
      for (const { name, source, setup } of missing) {
        if (setup.value.done) continue;
        try {
          await until(listing, ({ kind }) => kind === "ready", ctx);
          const { plugins } = runtime.value;
          if (plugins.rows().byName(name as PluginName) === undefined) {
            const { sources } = plugins;
            const request = sources.request(source, undefined);
            if (request.kind === "refused") throw Error(request.why);
            // Roam's cleanup after a clone fails now and then, when git still works in the folder.
            let staged = await sources.stage(request.request, undefined, ctx);
            for (let tries = 1; staged.kind !== "staged" && tries < TRIES; tries++) {
              await sleep(1000, ctx);
              staged = await sources.stage(request.request, undefined, ctx);
            }
            if (staged.kind !== "staged") throw Error(staged.why);
            const { changes } = await sources.submit([{ kind: "add", staged, turnOn: [] }], ctx);
            const outcome = changes[0]?.outcome;
            if (outcome?.kind !== "installed") throw Error(outcome && "why" in outcome ? outcome.why : "Roam did not install it");
          }
          await setup.change((draft) => {
            draft.done = true;
          }, ctx);
        } catch (error) {
          if (ctx.abortSignal?.aborted) return;
          reportError(`loom: ${name} was not installed; Loom tries again at the next start`, error, ctx);
        }
      }
    });
  });
}
