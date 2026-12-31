import assert from "node:assert/strict";
import { join } from "node:path";
import { it } from "node:test";
import { hue } from "../project-color.ts";

it("gives a name the hue that Threads gives it", async () => {
  assert.deepEqual([hue(""), hue("a"), hue("ab")], [0, 97, 225]);
  if (!process.env.THREADS_FOLDER) return;
  const threads = await import(join(process.env.THREADS_FOLDER, "project-badge.ts"));
  for (const name of ["loom", "inner", "Één map 🧵"]) assert.equal(hue(name), threads.hue(name));
});
