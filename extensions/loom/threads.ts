import { bool, contribute, type FacetHost, obj, type PiRoamPrincipal, type PluginName, reportError, until } from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { loom } from "./plugin.ts";

const THREADS = "dbachelder.threads" as PluginName;
const SOURCE = "git:github.com/dbachelder/pi-roam-threads";

/** Whether Threads was here once: whoever removes it after that does not get it back. */
const Setup = loom.document("threads-setup", {
  version: 1,
  schema: obj({ done: bool() }),
  initial: () => ({ done: false }),
  persist: true,
  checkpointWhen: () => true,
});

/**
 * Installs Dan Bachelder's Threads as a plugin source of its own, so it updates from his repository.
 * Roam looks for a source's plugins before it installs packages, so Loom cannot list Threads as a dependency.
 */
export function installThreads(host: FacetHost<PiRoamPrincipal>) {
  contribute(host, loom.id("threads"), (self) => {
    const setup = self.document(Setup);
    const runtime = self.registry(ServerRuntime);
    const listing = self.follow((observer, ctx) => runtime.value.plugins.sources.listed(observer, ctx));
    self.onLive(async (ctx) => {
      if (setup.value.done) return;
      try {
        await until(listing, ({ kind }) => kind === "ready", ctx);
        const { plugins } = runtime.value;
        if (plugins.rows().byName(THREADS) === undefined) {
          const { sources } = plugins;
          const request = sources.request(SOURCE, undefined);
          if (request.kind === "refused") throw Error(request.why);
          const staged = await sources.stage(request.request, undefined, ctx);
          if (staged.kind !== "staged") throw Error(staged.why);
          const { changes } = await sources.submit([{ kind: "add", staged, turnOn: [] }], ctx);
          const outcome = changes[0]?.outcome;
          if (outcome?.kind !== "installed") throw Error(outcome && "why" in outcome ? outcome.why : "Roam did not install it");
        }
        await setup.change((draft) => {
          draft.done = true;
        }, ctx);
      } catch (error) {
        if (!ctx.abortSignal?.aborted) reportError("loom: Threads was not installed; Loom tries again at the next start", error, ctx);
      }
    });
  });
}
