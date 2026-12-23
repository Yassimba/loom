import { readdir } from "node:fs/promises";
import { basename, join } from "node:path";

// Include projects organized by owner or team, without walking entire repositories.
export async function projects(home: string) {
  const folders = async (root: string) => {
    try {
      return (await readdir(root, { withFileTypes: true }))
        .filter((e) => e.isDirectory() && !e.name.startsWith(".") && e.name !== "node_modules")
        .map((e) => join(root, e.name));
    } catch {
      return [];
    }
  };
  const roots = await folders(join(home, "Projects"));
  return [...roots, ...(await Promise.all(roots.slice(0, 100).map(folders))).flat()];
}

export function matches(input: string, paths: string[]) {
  const query = input.toLowerCase();
  if (/[\\/]/.test(query) || query.startsWith(".")) return [];
  const rank = (path: string) => {
    const name = basename(path).toLowerCase();
    if (name === query) return 0;
    if (name.startsWith(query)) return 1;
    if (name.includes(query)) return 2;
    let offset = 0;
    for (const c of query) {
      offset = name.indexOf(c, offset);
      if (offset === -1) return 4;
      offset++;
    }
    return 3;
  };
  return [...new Set(paths)]
    .map((path) => ({ path, score: rank(path) }))
    .filter((item) => item.score < 4)
    .sort((a, b) => a.score - b.score)
    .slice(0, 20)
    .map((item) => item.path);
}
