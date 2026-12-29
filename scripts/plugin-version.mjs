// Pi Roam reads Loom's version from plugin.json. Changesets writes only package.json.
import { readFileSync, writeFileSync } from "node:fs";
import pkg from "../package.json" with { type: "json" };

const file = new URL("../plugin.json", import.meta.url);
writeFileSync(file, readFileSync(file, "utf8").replace(/("version": )"[^"]*"/, `$1"${pkg.version}"`));
