import assert from "node:assert/strict";
import { globSync, readFileSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { join, resolve } from "node:path";
import { it } from "node:test";
import { pathToFileURL } from "node:url";

const root = resolve(import.meta.dirname, "../../..");
const LIST = join(import.meta.dirname, "stored-formats.json");
const REPLACED = ["@earendil-works/pi-roam/v1", "@earendil-works/chord/plugins"];
const RECORDER = pathToFileURL(join(import.meta.dirname, "recorded-v1.ts")).href;

it("raises the version of each stored format that changed", async () => {
  registerHooks({
    resolve: (specifier, context, next) => {
      if (REPLACED.includes(specifier) && context.parentURL !== RECORDER && !context.parentURL?.includes("/node_modules/"))
        return { url: RECORDER, shortCircuit: true };
      try {
        return next(specifier, context);
      } catch (error) {
        // pi-anthropic-auth leaves out the .ts, which only a bundler accepts.
        if (!specifier.startsWith(".")) throw error;
        return next(`${specifier}.ts`, context);
      }
    },
  });
  const { stored } = (await import(RECORDER)) as typeof import("./recorded-v1.ts");
  const { chord } = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { chord: { plugins: string[] } };
  for (const folder of chord.plugins)
    for (const file of globSync("**/{server,worker,contract}.ts", { cwd: join(root, folder), exclude: ["node_modules", "test"] }))
      await import(pathToFileURL(join(root, folder, file)).href);

  const saved = JSON.parse(readFileSync(LIST, "utf8")) as typeof stored;
  const changed: string[] = [];
  const added: string[] = [];
  for (const [name, versions] of Object.entries(stored))
    for (const [version, fingerprint] of Object.entries(versions)) {
      const before = saved[name]?.[version];
      if (before === undefined) {
        added.push(`${name} ${version}`);
        saved[name] = { ...saved[name], [version]: fingerprint };
      } else if (before !== fingerprint) changed.push(`${name} ${version}`);
    }
  assert.deepEqual(changed, [], "These formats changed but kept their version, so Roam would refuse the data people have. Raise it and extend `migrate`");
  if (added.length > 0) {
    const sorted = Object.fromEntries(Object.entries(saved).sort(([a], [b]) => (a < b ? -1 : 1)));
    writeFileSync(LIST, `${JSON.stringify(sorted, null, 2)}\n`);
  }
  assert.deepEqual(added, [], "New formats, now added to stored-formats.json. Commit that file with your change and run this again");
});
