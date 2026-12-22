import { mkdirSync, readdirSync, readlinkSync, symlinkSync, unlinkSync } from "node:fs";
import { dirname, join } from "node:path";

function target(path) {
  try {
    return readlinkSync(path);
  } catch (error) {
    if (error.code === "ENOENT") return undefined;
    if (error.code === "EINVAL") return null;
    throw error;
  }
}

export function linkLoom(root, home) {
  const pi = join(home, ".config/pi");
  const links = [[join(pi, "skills/loom"), join(root, "skills")]];
  for (const name of readdirSync(join(root, "agents"))) {
    if (name.endsWith(".md")) links.push([join(pi, "prompts", `loom-${name}`), join(root, "agents", name)]);
  }
  for (const cmd of ["add-dir", "dirs", "rm-dir"]) {
    const path = join(pi, "prompts", `${cmd}.md`);
    const source = join(root, "extensions/pi-add-dir/prompts", `${cmd}.md`);
    const existing = target(path);
    if (existing === undefined || existing === source) links.push([path, source]);
  }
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
