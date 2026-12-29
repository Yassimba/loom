// Pi Roam reads the version of each of Loom's plugins from its plugin.json. Changesets writes only package.json.
import { readFileSync, writeFileSync } from "node:fs";
import pkg from "../package.json" with { type: "json" };

for (const folder of pkg.chord.plugins) {
  const file = new URL(`../${folder}/plugin.json`, import.meta.url);
  writeFileSync(file, readFileSync(file, "utf8").replace(/("version": )"[^"]*"/, `$1"${pkg.version}"`));
}
