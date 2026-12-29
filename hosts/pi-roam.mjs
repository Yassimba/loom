import { mkdirSync, readdirSync, readlinkSync, symlinkSync, unlinkSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

/** Where Loom puts pi-web-access's MCP server: a path that stays the same when Loom updates. */
export const webAccess = (home) => join(home, ".config/pi/loom-web-access.js");
const webAccessLinks = (root, home) => [[webAccess(home), createRequire(join(root, "package.json")).resolve("pi-web-access/dist/mcp-cli.js")]];

function skillLinks(root, home) {
  const pi = join(home, ".config/pi");
  const prompts = readdirSync(join(root, "agents")).filter((name) => name.endsWith(".md"));
  return [[join(pi, "skills/loom"), join(root, "skills")], ...prompts.map((name) => [join(pi, "prompts", `loom-${name}`), join(root, "agents", name)])];
}

/** Puts Loom's skills and agents where Pi Roam looks for them. Answers what takes them away again. */
export const linkSkills = (root, home) => link(skillLinks(root, home));
/** Puts the web search server at `webAccess(home)`. Answers what takes it away again. */
export const linkWebAccess = (root, home) => link(webAccessLinks(root, home));

function target(path) {
  try {
    return readlinkSync(path);
  } catch (error) {
    if (error.code === "ENOENT") return undefined;
    if (error.code === "EINVAL") return null;
    throw error;
  }
}

function link(links) {
  const owned = [];
  const release = () => {
    for (const [path, source] of owned.splice(0)) if (target(path) === source) unlinkSync(path);
  };
  try {
    for (const [path, source] of links) {
      const current = target(path);
      if (current !== undefined && current !== source) throw Error(`Refusing to overwrite ${path}`);
      if (current === undefined) {
        mkdirSync(dirname(path), { recursive: true });
        symlinkSync(source, path);
      }
      owned.push([path, source]);
    }
  } catch (error) {
    release();
    throw error;
  }
  return release;
}
