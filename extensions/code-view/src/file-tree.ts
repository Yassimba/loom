// All files of a project as folders in folders.

export type FileNode = { id: string; name: string; children?: FileNode[] };

/** From paths with `/`. Folders come first, then all from A to Z. */
export function treeOf(paths: readonly string[]): FileNode[] {
  const root: FileNode[] = [];
  const folders = new Map<string, FileNode[]>([["", root]]);
  const inside = (folder: string): FileNode[] => {
    const known = folders.get(folder);
    if (known) return known;
    const children: FileNode[] = [];
    folders.set(folder, children);
    const cut = folder.lastIndexOf("/");
    inside(folder.slice(0, Math.max(cut, 0))).push({ id: folder, name: folder.slice(cut + 1), children });
    return children;
  };
  for (const path of paths) {
    const cut = path.lastIndexOf("/");
    inside(path.slice(0, Math.max(cut, 0))).push({ id: path, name: path.slice(cut + 1) });
  }
  const { compare } = new Intl.Collator("en", { numeric: true });
  for (const nodes of folders.values()) nodes.sort((a, b) => Number(!a.children) - Number(!b.children) || compare(a.name, b.name));
  return root;
}

/** Reads `git ls-files -t -z`: each file with a letter before it, R for one that is no longer on disk. */
export function pathsFromGit(output: string): string[] {
  const entries = output.split("\0").filter(Boolean);
  const removed = new Set(entries.filter((each) => each.startsWith("R ")).map((each) => each.slice(2)));
  return [...new Set(entries.map((each) => each.slice(2)))].filter((path) => !removed.has(path));
}
