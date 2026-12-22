import { homedir } from "node:os";
import { pluginFile } from "@earendil-works/chord/plugins";
import { contribute, defineFacet, untilAborted } from "@earendil-works/pi-roam/v1";
import { linkLoom } from "./hosts/pi-roam.mjs";
import { loom } from "./plugin.ts";

export default defineFacet((host) => {
  contribute(host, loom.id("links"), (self) => {
    self.onLive(async (ctx) => {
      const release = linkLoom(pluginFile("."), homedir());
      try {
        await untilAborted(ctx);
      } finally {
        release();
      }
    });
  });
});
