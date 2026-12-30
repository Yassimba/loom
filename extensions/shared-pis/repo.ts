import type { RemoteSession, SharedPi } from "./contract.ts";

const LINE_MAX = 2_048;
/** `git@host:path`. A one-letter host is a Windows drive. */
const SCP = /^(?:[^@/]+@)?([\w.-]{2,}):(?!\/\/)([^?#]+)$/;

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

export type ReadRepos = ReadonlyMap<string, string | null>;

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

export type SharedRow = { row: RemoteSession; pi: string; owner: string; away: boolean };
export const rowsOf = ({ pi, owner, status, sessions }: SharedPi): SharedRow[] => sessions.map((row) => ({ row, pi, owner, away: status !== "online" }));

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
    .filter(({ sessions }, i) => sessions.length || !pis[i]?.sessions.length);
  return { under, others };
}
