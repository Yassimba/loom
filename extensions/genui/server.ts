import { readFile } from "node:fs/promises";
import { pluginFile } from "@earendil-works/chord/plugins";
import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { Http } from "@earendil-works/pi-roam/v1/server";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { CardsKind, SWITCHES } from "./own.ts";
import { genui } from "./plugin.ts";
import { SCRIPT_PATH } from "./vendor/address.ts";
import { ECHARTS_PATH } from "./vendor/echarts-address.ts";

const Switches = genui.thingValue(CardsKind, "switches", switchesValue(SWITCHES));

export default defineFacet((host) => {
  serveToolSwitches(host, CardsKind, SWITCHES, Switches);
  contribute(host, genui.id("openui"), (self) =>
    self.contribute(Http, {
      // Public, because a script element sends no sign-in.
      routes: {
        [`GET ${SCRIPT_PATH}`]: { public: true, handler: script("vendor/openui.js.gz") },
        [`GET ${ECHARTS_PATH}`]: { public: true, handler: script("vendor/echarts.js.gz") },
      },
      scripts: [SCRIPT_PATH, ECHARTS_PATH],
    }),
  );
});

const script = (file: string) => async () => {
  const script = await readFile(pluginFile(file));
  return {
    kind: "bytes" as const,
    mime: "text/javascript",
    size: script.length,
    read: async (offset: number, length: number) => script.subarray(offset, offset + length),
    headers: { "Content-Encoding": "gzip", "Cache-Control": "public, max-age=31536000, immutable" },
  };
};
