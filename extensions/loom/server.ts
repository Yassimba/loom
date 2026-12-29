import { homedir } from "node:os";
import { resolve } from "node:path";
import { pluginFile } from "@earendil-works/chord/plugins";
import { contribute, defineFacet, untilAborted } from "@earendil-works/pi-roam/v1";
import { linkSkills } from "../../hosts/pi-roam.mjs";
import { loom } from "./plugin.ts";
import { installThreads } from "./threads.ts";

export default defineFacet((host) => {
  installThreads(host);
  contribute(host, loom.id("links"), (self) => {
    self.onLive(async (ctx) => {
      const release = linkSkills(resolve(pluginFile("."), "../.."), homedir());
      try {
        await untilAborted(ctx);
      } finally {
        release();
      }
    });
  });
});
