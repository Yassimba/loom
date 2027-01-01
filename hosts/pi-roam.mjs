import { mkdirSync, readdirSync, readlinkSync, symlinkSync, unlinkSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

export const webAccess = (home) => join(home, ".config/pi/loom-web-access.js");
const webAccessLinks = (root, home) => [[webAccess(home), createRequire(join(root, "package.json")).resolve("pi-web-access/dist/mcp-cli.js")]];

function skillLinks(root, home) {
  const pi = join(home, ".config/pi");
  const promptsIn = (folder, prefix) =>
    readdirSync(join(root, folder))
      .filter((name) => name.endsWith(".md"))
      .map((name) => [join(pi, "prompts", prefix + name), join(root, folder, name)]);
  return [[join(pi, "skills/loom"), join(root, "skills")], ...promptsIn("agents", "loom-"), ...promptsIn("prompts", "")];
}

export const linkSkills = (root, home) => link(skillLinks(root, home));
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
      if (current !== undefined && current !== source) throw Error(`Refusing to overwrite ${path}. Move or delete it, then restart Pi Roam`);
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
