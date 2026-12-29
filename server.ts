import { homedir } from "node:os";
import { pluginFile } from "@earendil-works/chord/plugins";
import { contribute, defineFacet, reportError, untilAborted } from "@earendil-works/pi-roam/v1";
import { McpServerKind } from "@earendil-works/pi-roam/v1/mcp";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import { serveAutocompact } from "./extensions/autocompact/server.ts";
import { serveTags } from "./extensions/person-tags/server.ts";
import { linkLoom, webAccess } from "./hosts/pi-roam.mjs";
import { loom } from "./plugin.ts";

export default defineFacet((host, self) => {
  serveAutocompact(host);
  serveTags(host, self);
  contribute(host, loom.id("links"), (self) => {
    const things = self.get(Things, {});
    self.onLive(async (ctx) => {
      const release = linkLoom(pluginFile("."), homedir());
      try {
        // Its tools are `mcp__web__…`. The key makes every later start find this server instead of adding another.
        await makeThing(
          things,
          McpServerKind,
          {
            workspace: await things.pi({}, ctx),
            name: "web",
            input: { transport: { kind: "stdio", command: "node", args: [webAccess(homedir())] } },
            by: { kind: "plugin", plugin: loom.name },
            key: loom.id("web"),
          },
          ctx,
        ).catch((error) => reportError("loom: the web search server was not added", error, ctx));
        await untilAborted(ctx);
      } finally {
        release();
      }
    });
  });
});
