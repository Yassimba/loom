// Finds the repositories of the projects, and the places they come from.
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);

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

/** The repository of each project, by each of its remotes. Git finds it from a folder inside it and from a worktree too. */
export async function clonesOf(projects: readonly string[]): Promise<Clone[]> {
  const found = await Promise.all(
    projects.map(async (folder) => {
      // Fails without a repository or a remote.
      const { stdout } = await run("git", ["-C", folder, "config", "--local", "--get-regexp", "^remote\\..*\\.url$"]).catch(() => ({ stdout: "" }));
      return stdout.split("\n").flatMap((line) => {
        const remote = remoteOf(line.slice(line.indexOf(".url ") + 5));
        return remote ? [{ folder, ...remote }] : [];
      });
    }),
  );
  return found.flat();
}
