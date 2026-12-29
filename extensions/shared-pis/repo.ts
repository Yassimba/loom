import type { RemoteSession, SharedPi } from "./contract.ts";

/** The longest line read as an address: another Pi writes them, and a pattern takes ages over an endless one. */
const LINE_MAX = 2_048;
/** `git@host:path`. A host of one letter is a Windows drive. */
const SCP = /^(?:[^@/]+@)?([\w.-]{2,}):(?!\/\/)([^?#]+)$/;

/**
 * The repository a git remote names, the same for everyone who works on it: `host/path`. Never what signs someone in,
 * which a remote can hold. None for a folder on a disk.
 */
export function repoOf(remote: string): string | undefined {
  if (remote.length > LINE_MAX) return undefined;
  const text = remote.trim();
  const scp = SCP.exec(text);
  const url = scp ? undefined : URL.parse(text);
  if (url?.protocol === "file:") return undefined;
  const [host, path] = scp ? scp.slice(1) : [url?.hostname, url?.pathname];
  const name = path?.replace(/^\/+|\/+$/g, "").replace(/\.git$/i, "");
  return host && name ? `${host}/${name}`.toLowerCase() : undefined;
}

/** The address of `origin` in the text of a git config. */
export function originIn(config: string): string | undefined {
  let inOrigin = false;
  for (const line of config.split("\n")) {
    if (line.length > LINE_MAX) continue;
    const text = line.trim();
    if (text.startsWith("[")) inOrigin = /^\[remote\s+"origin"\]/i.test(text);
    const url = inOrigin ? /^url\s*=\s*"?([^"]+)"?$/i.exec(text)?.[1] : undefined;
    if (url) return url;
  }
  return undefined;
}

/** What the folders of sessions said: a repository, or `null` for one with no remote. One that can't be read is not in it. */
export type ReadRepos = ReadonlyMap<string, string | null>;

/**
 * The sessions with their repositories. A worktree or a folder inside a repository can't be read by most people, so
 * such a session has the repository of the others in its project, if those are all in one and the same.
 */
export function withRepos(sessions: readonly RemoteSession[], read: ReadRepos): RemoteSession[] {
  const inProject = new Map<string, Set<string | null>>();
  for (const { session, project } of sessions) {
    const repo = read.get(session);
    if (project && repo !== undefined) inProject.set(project.id, (inProject.get(project.id) ?? new Set()).add(repo));
  }
  return sessions.map((row) => {
    const repo = read.get(row.session);
    const [only, ...more] = inProject.get(row.project?.id ?? "") ?? [];
    return { ...row, repo: repo !== undefined ? repo : only && !more.length ? only : null };
  });
}

/** A shared session and whose it is; `away`: its Pi can't be reached now. */
export type SharedRow = { row: RemoteSession; pi: string; owner: string; away: boolean };
export const rowsOf = ({ pi, owner, status, sessions }: SharedPi): SharedRow[] => sessions.map((row) => ({ row, pi, owner, away: status !== "online" }));

/** The shared sessions on a repository of yours, by your project, and what is left of each Pi. */
export function byProject(pis: readonly SharedPi[], projects: Readonly<Record<string, string>>) {
  const byRepo = Map.groupBy(
    pis.flatMap(rowsOf).sort((a, b) => b.row.touchedAt - a.row.touchedAt),
    ({ row }) => row.repo,
  );
  const under = Object.entries(projects).flatMap(([project, repo]) => {
    const sessions = byRepo.get(repo);
    return sessions ? [{ project, sessions }] : [];
  });
  const mine = new Set(Object.values(projects));
  const others = pis
    .map((pi) => ({ ...pi, sessions: pi.sessions.filter(({ repo }) => repo === null || !mine.has(repo)) }))
    // A folder left empty by the move would say that they share nothing.
    .filter(({ sessions }, i) => sessions.length || !pis[i]?.sessions.length);
  return { under, others };
}
