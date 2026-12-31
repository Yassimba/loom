// Copies the version to each plugin.json, where Pi Roam reads it. Changesets updates only package.json.
import { readFileSync, writeFileSync } from "node:fs";
import pkg from "../package.json" with { type: "json" };

for (const folder of pkg.chord.plugins) {
  const file = new URL(`../${folder}/plugin.json`, import.meta.url);
  writeFileSync(file, readFileSync(file, "utf8").replace(/("version": )"[^"]*"/, `$1"${pkg.version}"`));
}
