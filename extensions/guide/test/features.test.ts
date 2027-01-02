import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { it } from "node:test";
import { fullName, GOALS, NEWS, STEPS } from "../src/features.ts";

const root = resolve(import.meta.dirname, "../../..");
const { chord } = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { chord: { plugins: string[] } };
const plugins = chord.plugins.map((path) => (JSON.parse(readFileSync(join(root, path, "plugin.json"), "utf8")) as { name: string }).name);
const features = GOALS.flatMap((goal) => goal.features);

it("tells about every plugin of Loom, so add a new plugin to GOALS in src/features.ts", () => {
  const own = fullName(basename(resolve(import.meta.dirname, "..")));
  assert.deepEqual([...new Set(features.map(({ plugin }) => fullName(plugin)))].sort(), plugins.filter((name) => name !== own).sort());
});

it("only names plugins that exist, and says for each feature how to use it", () => {
  for (const { plugin } of [...STEPS, ...NEWS]) assert.ok(plugins.includes(fullName(plugin)), plugin);
  for (const { does, prompt, how } of features) assert.ok(prompt || how, does);
});

it("shows at most three pieces of news, each with an id of its own", () => {
  assert.ok(NEWS.length <= 3);
  assert.equal(new Set(NEWS.map(({ id }) => id)).size, NEWS.length);
});
