import assert from "node:assert";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import marketplace from "../.claude-plugin/marketplace.json" with { type: "json" };
import { readFrontmatter } from "../hosts/frontmatter.mjs";
import pkg from "../package.json" with { type: "json" };

function checkFrontmatter(file, name) {
  const front = readFrontmatter(file);
  assert.equal(front.name, name, `${file}: frontmatter name must be "${name}"`);
  assert(front.description, `${file}: frontmatter needs a description`);
}

for (const name of readdirSync("skills")) checkFrontmatter(`skills/${name}/SKILL.md`, name);
for (const file of readdirSync("agents")) checkFrontmatter(`agents/${file}`, file.slice(0, -3));

for (const file of readdirSync("prompts")) assert(readFrontmatter(`prompts/${file}`).description, `prompts/${file}: frontmatter needs a description`);

for (const role of marketplace.plugins) for (const skill of role.skills ?? []) assert(existsSync(skill), `${role.name} lists ${skill}, which does not exist`);

for (const path of [...pkg.pi.extensions, ...pkg.pi.skills, ...pkg.pi.prompts])
  assert(path.includes("*") || existsSync(path), `package.json: "pi" lists ${path}, which does not exist`);

for (const dir of [".", ...readdirSync("extensions").map((name) => `extensions/${name}`)])
  assert(!existsSync(`${dir}/.claude-plugin/plugin.json`), `${dir}/.claude-plugin/plugin.json: put the manifest in marketplace.json instead`);

for (const folder of pkg.chord.plugins) {
  const { version } = JSON.parse(readFileSync(`${folder}/plugin.json`, "utf8"));
  assert.equal(version, pkg.version, `${folder}/plugin.json and package.json have different versions. Run node scripts/plugin-version.mjs`);
}
