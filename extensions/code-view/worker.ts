import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { Vcs } from "@earendil-works/pi-roam/v1/vcs";
import { admitBySessionAccess, defineExtension, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { MachineProcesses } from "@earendil-works/pi-roam/v1/worker/environments";
import { HarnessPlugins, SessionHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { genuiExtension } from "../genui/contract.worker.ts";
import { Ask } from "./ask.ts";
import { Diff, FileView, GUIDANCE } from "./card-parts.ts";
import { paneHelper } from "./helper.ts";
import { LanguageServers } from "./lsp.ts";
import { Helper } from "./own.ts";
import { codeView } from "./plugin.ts";
import { WORKTREES } from "./src/prompts.ts";

const cards = genuiExtension({ title: "Code view", guidance: GUIDANCE }, (genui) => {
  genui.registerComponent(FileView);
  genui.registerComponent(Diff);
});

export default defineFacet((host, self) => {
  cards.setup(host, self);
  contribute(host, codeView.id("tasks"), (part) => {
    part.contribute(HarnessPlugins, [defineExtension({ name: codeView.id("tasks"), tasks: [Ask], sections: [{ key: "worktrees", render: () => WORKTREES }] })]);
  });
  host.serve(
    Helper,
    ({ session }, _principal, _admitted, part) => {
      const harness = part.registry(SessionHarness);
      const processes = part.registry(MachineProcesses);
      const runtime = part.registry(WorkerRuntime);
      const servers = part.open(
        async () => new LanguageServers(() => processes.value),
        (opened) => opened.close(),
      );
      return paneHelper({
        harness: () => harness.value,
        withReview: (use, context) => runtime.value.host.root(async (asAgents) => use(await asAgents.get(Vcs, { session }), asAgents), context),
        servers: () => servers.value,
      });
    },
    { admit: admitBySessionAccess(Helper) },
  );
});
