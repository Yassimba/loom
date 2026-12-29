import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { linkSkills, linkWebAccess, webAccess } from "../hosts/pi-roam.mjs";

test("Roam links shared sources and preserves unrelated files", (t) => {
  const home = mkdtempSync(join(tmpdir(), "loom-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const root = resolve(import.meta.dirname, "..");
  const config = join(home, ".config/pi");
  const prompts = join(config, "prompts");
  mkdirSync(prompts, { recursive: true });
  const conflict = join(prompts, "loom-comment-sicko.md");
  writeFileSync(conflict, "mine");
  assert.throws(() => linkSkills(root, home), /Refusing to overwrite/);
  assert.deepEqual(readdirSync(join(config, "skills")), []);
  rmSync(conflict);
  const existing = join(prompts, "dirs.md");
  writeFileSync(existing, "personal command");
  const release = linkSkills(root, home);
  const releaseWeb = linkWebAccess(root, home);
  assert.equal(readFileSync(existing, "utf8"), "personal command");
  for (const name of ["add-dir", "rm-dir"]) assert.ok(!readdirSync(prompts).includes(`${name}.md`));
  assert.equal(realpathSync(join(config, "skills/loom")), realpathSync(join(root, "skills")));
  for (const name of readdirSync(join(root, "agents")).filter((n) => n.endsWith(".md")))
    assert.equal(realpathSync(join(prompts, `loom-${name}`)), realpathSync(join(root, "agents", name)));
  assert.equal(realpathSync(webAccess(home)), realpathSync(join(root, "node_modules/pi-web-access/dist/mcp-cli.js")));
  rmSync(conflict);
  writeFileSync(conflict, "mine");
  release();
  release();
  releaseWeb();
  assert.ok(!existsSync(webAccess(home)));
  assert.equal(readFileSync(conflict, "utf8"), "mine");
  assert.deepEqual(readdirSync(prompts).sort(), ["dirs.md", "loom-comment-sicko.md"]);
  assert.deepEqual(readdirSync(join(config, "skills")), []);
});
