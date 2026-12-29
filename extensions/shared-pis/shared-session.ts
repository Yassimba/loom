import { rankLabel } from "@earendil-works/pi-roam/v1/mentions";
import type { RemoteSession, SharedPi, SharedSession } from "./contract.ts";

const RADIUS = "https://radius.earendil.com";
/** The Mac app's own links. It opens the other Pi in its own window. */
const MAC_APP = "com.earendil.pi-roam://open";

/** A session's page on the other Pi: in the Mac app, or in Radius, which signs the reader in first. */
export function linkTo({ pi, organization, session }: SharedSession, inMacApp: boolean): string {
  const page = `at/w/${encodeURIComponent(session)}?app=pi.coding.app`;
  const server = encodeURIComponent(pi);
  return inMacApp ? `${MAC_APP}/${server}/${page}` : `${RADIUS}/pi/${encodeURIComponent(organization)}/${server}/${page}`;
}

export type Match = { at: SharedSession; name: string; hint: string; score: number };

/** The scores Pi lists for its own sessions: a word, its start or a part of it, never letters merely in order. */
const MATCH_MIN = 50;
const SHOWN = 20;

/** The shared sessions whose name, project or owner matches `query`, the best and then the newest first. */
export function matching(pis: readonly SharedPi[], query: string): Match[] {
  const found = pis.flatMap(({ pi, organization, owner, sessions }) =>
    sessions
      .filter(({ name }) => name)
      .map((row: RemoteSession) => ({
        at: { pi, organization, session: row.session },
        name: row.name,
        hint: row.project ? `${owner} › ${row.project.name}` : owner,
        touchedAt: row.touchedAt,
        score: query.trim() ? Math.max(...[row.name, row.project?.name ?? "", owner].map((words) => rankLabel(query, words))) : MATCH_MIN,
      })),
  );
  return (
    found
      .filter(({ score }) => score >= MATCH_MIN)
      .sort((a, b) => b.score - a.score || b.touchedAt - a.touchedAt)
      .slice(0, SHOWN)
      // Pi orders equal scores by name: a hair less for each keeps the newest first.
      .map(({ at, name, hint, score }, i) => ({ at, name, hint, score: score - i / 1000 }))
  );
}
