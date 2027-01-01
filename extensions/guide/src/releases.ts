import type { Artifact } from "@earendil-works/pi-roam/v1";
import { type Release, readChangelog } from "./changelog.ts";

const TIMEOUT_MS = 20_000;
const GITHUB = /github\.com[/:]([^/]+\/[^/]+?)(?:\.git)?\/?$/;

/** Where the files of the newest version are. Missing if Loom does not follow a branch on GitHub. */
export function filesOf(running: Artifact | null): string | undefined {
  if (running?.kind !== "git") return undefined;
  const repository = GITHUB.exec(running.url)?.[1];
  const { ref } = running;
  const branch = ref.kind === "head" ? "HEAD" : ref.kind === "branch" ? `refs/heads/${ref.name}` : undefined;
  return repository && branch ? `https://raw.githubusercontent.com/${repository}/${branch}` : undefined;
}

export const isNewer = (version: string, than: string) => version.localeCompare(than, "en", { numeric: true }) > 0;

/** The version that Pi would update to, or undefined if it is not newer. Not each change of the branch is a release. */
export async function findNewer(files: string, running: string, signal: AbortSignal | undefined): Promise<{ version: string; changes: Release[] } | undefined> {
  const read = async (path: string) => {
    const answer = await fetch(`${files}/${path}`, { signal: AbortSignal.any([AbortSignal.timeout(TIMEOUT_MS), ...(signal ? [signal] : [])]) });
    if (!answer.ok) throw Error(`${path}: ${answer.status}`);
    return answer.text();
  };
  const { version } = JSON.parse(await read("package.json")) as { version?: unknown };
  if (typeof version !== "string" || !isNewer(version, running)) return undefined;
  // People can update without knowing what changed.
  const changelog = await read("CHANGELOG.md").catch(() => "");
  return { version, changes: readChangelog(changelog, Number.POSITIVE_INFINITY).filter((it) => isNewer(it.version, running)) };
}
