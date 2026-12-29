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
        // Its tools are `mcp__web__…`. The key makes every later start find this server instead of adding another. It
        // names the plugin that Loom was before it became several: with another key, people would get a second server.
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
        ).catch((error) => reportError("web-search: the web search server was not added", error, ctx));
        await untilAborted(ctx);
      } finally {
        release();
      }
    });
  });
});
