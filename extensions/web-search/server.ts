import { homedir } from "node:os";
import { resolve } from "node:path";
import { pluginFile } from "@earendil-works/chord/plugins";
import { contribute, defineFacet, reportError, untilAborted } from "@earendil-works/pi-roam/v1";
import { McpServerKind } from "@earendil-works/pi-roam/v1/mcp";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import { linkWebAccess, webAccess } from "../../hosts/pi-roam.mjs";
import { webSearch } from "./plugin.ts";

export default defineFacet((host) => {
  contribute(host, webSearch.id("server"), (self) => {
    const things = self.get(Things, {});
    self.onLive(async (ctx) => {
      const release = linkWebAccess(resolve(pluginFile("."), "../.."), homedir());
      try {
        // The tools are named `mcp__web__…`. The key makes later starts find this server instead of adding another. It
        // holds the plugin's old name, because a new key would give people a second server.
        await makeThing(
          things,
          McpServerKind,
          {
            workspace: await things.pi({}, ctx),
            name: "web",
            input: { transport: { kind: "stdio", command: "node", args: [webAccess(homedir())] } },
            by: { kind: "plugin", plugin: webSearch.name },
            key: "yassimba.loom.web",
          },
          ctx,
        ).catch((error) => reportError("web-search: can't add the web search server", error, ctx));
        await untilAborted(ctx);
      } finally {
        release();
      }
    });
  });
});
