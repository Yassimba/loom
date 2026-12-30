// Finds the repositories on this computer and the places they come from.
import { readdir, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, relative, sep } from "node:path";

const DEPTH = 6;
/** A folder of projects can be a repository of its own: look on in it, not through all of its code. */
const DEPTH_INSIDE = 2;
const SKIPPED = new Set(["node_modules", "Library", "vendor", "dist", "target"]);

export type Clone = { readonly folder: string; readonly host: string; readonly path: string };

/** The host and path of a remote's address; none for a folder on a disk. */
export function remoteOf(url: string): { host: string; path: string } | undefined {
  const at = /^(?:https?|ssh|git):\/\/(?:[^@/]*@)?([^/:]+)(?::\d+)?\/(.+)$/.exec(url) ?? /^(?:[^@/]+@)?([^/:]{2,}):(?!\/\/)(.+)$/.exec(url);
  const path = at?.[2]
    ?.replace(/\/+$/, "")
    .replace(/\.git$/, "")
    .replace(/^\/+/, "");
  return at?.[1] && path?.includes("/") ? { host: at[1].toLowerCase(), path } : undefined;
}

/** The addresses of all remotes in a git config. */
export function remotesIn(config: string): string[] {
  const urls: string[] = [];
  let inRemote = false;
  for (const line of config.split("\n")) {
    if (/^\s*\[/.test(line)) inRemote = /^\s*\[remote /.test(line);
    const url = inRemote ? /^\s*url\s*=\s*(.+?)\s*$/.exec(line)?.[1] : undefined;
    if (url) urls.push(url);
  }
  return urls;
}

/** Where to look: from a project in `~/projects/work/app`, all of `~/projects`. */
export function rootsOf(projects: readonly string[], home = homedir()): string[] {
  const roots = projects.map((folder) => {
    const below = relative(home, folder);
    if (below === "" || below.startsWith("..")) return folder === home ? undefined : folder;
    const [first = "", ...rest] = below.split(sep);
    return first.startsWith(".") ? (rest.length > 0 ? folder : undefined) : join(home, first);
  });
  return [...new Set(roots.filter((root) => root !== undefined))];
}

/** Every clone in `roots`, by each of its remotes. Worktrees are left out: their repository is there too. */
export async function clonesIn(roots: readonly string[]): Promise<Clone[]> {
  const found: Clone[] = [];
  const look = async (folder: string, depth: number): Promise<void> => {
    const entries = await readdir(folder, { withFileTypes: true }).catch(() => []);
    const git = entries.find(({ name }) => name === ".git");
    if (git) {
      const config = git.isDirectory() ? await readFile(join(folder, ".git", "config"), "utf8").catch(() => "") : "";
      for (const url of remotesIn(config)) {
        const remote = remoteOf(url);
        if (remote) found.push({ folder, ...remote });
      }
    }
    const left = git ? Math.min(depth, DEPTH_INSIDE) : depth;
    if (left === 0) return;
    await Promise.all(
      entries.filter((it) => it.isDirectory() && !it.name.startsWith(".") && !SKIPPED.has(it.name)).map((it) => look(join(folder, it.name), left - 1)),
    );
  };
  await Promise.all(roots.map((root) => look(root, DEPTH)));
  return found;
}
