import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { defineExtension, hook, ToolTask } from "@earendil-works/pi-roam/v1/worker";
import { HarnessPlugins } from "@earendil-works/pi-roam/v1/worker/harness";
import { rtk } from "./plugin.ts";
import { INSTRUCTION, wrap } from "./src/wrap.ts";

const shorten = hook(ToolTask, {
  beforeTool: (call) => {
    // A script that calls bash often parses the output, so it gets all of it.
    if (call.name !== "bash" || call.parent) return undefined;
    const { command } = call.arguments;
    return typeof command === "string" ? { arguments: { ...call.arguments, command: wrap(command) } } : undefined;
  },
});

export default defineFacet((host) => {
  contribute(host, rtk.id("shorten"), (self) => {
    self.contribute(HarnessPlugins, [defineExtension({ name: rtk.id("shorten"), hooks: [shorten], sections: [{ key: "rtk", render: () => INSTRUCTION }] })]);
  });
});
