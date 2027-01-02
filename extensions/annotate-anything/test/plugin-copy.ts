import { cp, mkdtemp, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** Copies the plugin out of this repo, whose `node_modules` also holds Pi's own plugins. */
export async function pluginCopy(): Promise<string> {
  const copy = await mkdtemp(join(tmpdir(), "annotate-plugin-"));
  for (const name of await readdir(ROOT)) if (/\.(tsx?|css|json|md)$/.test(name) && name !== "package-lock.json") await cp(join(ROOT, name), join(copy, name));
  return copy;
}
