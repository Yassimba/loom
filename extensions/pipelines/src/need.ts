// What a change needs next, and from whom.
import type { Change, Repo } from "../contract.ts";

export type Act = "fix" | "solve" | "rebase" | "threads" | "review" | "merge";
export type Reason =
  "failed" | "conflict" | "rebaseNeeded" | "threads" | "ready" | "approval" | "checking" | "blocked" | "draft" | "asksReview" | "authorConflict";
export type Need = { readonly group: "running" | "you" | "others" | "draft"; readonly reason: Reason; readonly act?: Act; readonly rank: number };

const MONTH = 30 * 86_400_000;
export const isOld = (updatedAt: number, now: number) => now - updatedAt > MONTH;

export function needOf(change: Change): Need {
  const { mine, review, draft, state, merge } = change;
  if (state === "running" || state === "waiting") return { group: "running", reason: "checking", rank: 0 };
  if (review) {
    return merge === "conflict" ? { group: "others", reason: "authorConflict", rank: 4 } : { group: "you", reason: "asksReview", act: "review", rank: 2 };
  }
  const reason: Reason = (
    {
      conflict: "conflict",
      rebase: "rebaseNeeded",
      threads: "threads",
      ready: "ready",
      approval: "approval",
      checking: "checking",
      blocked: "blocked",
    } as const
  )[merge];
  if (!mine) return { group: draft ? "draft" : "others", reason: draft ? "draft" : state === "failed" ? "failed" : reason, rank: 5 };
  if (state === "failed") return { group: "you", reason: "failed", act: "fix", rank: 0 };
  if (merge === "conflict") return { group: "you", reason, act: "solve", rank: 1 };
  if (draft) return { group: "draft", reason: "draft", rank: 5 };
  if (merge === "rebase") return { group: "you", reason, act: "rebase", rank: 1 };
  if (merge === "threads") return { group: "you", reason, act: "threads", rank: 1 };
  if (merge === "ready") return { group: "you", reason, act: "merge", rank: 3 };
  return { group: "others", reason, rank: 4 };
}

/** Whether every word of `query` is in one of `texts`. */
export function matches(query: string, ...texts: readonly string[]): boolean {
  const all = texts.join(" ").toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => all.includes(word));
}

/** Fresh before old, then by how much it asks, then the newest first. */
export function byNeed(now: number) {
  return (a: { need: Need; at: number }, b: { need: Need; at: number }) =>
    Number(isOld(a.at, now)) - Number(isOld(b.at, now)) || a.need.rank - b.need.rank || b.at - a.at;
}

/** What asks for a look first: what runs, a broken main branch, then the last day with runs, and the busiest. */
export function byLife(running: ReadonlySet<string>) {
  const last = ({ days }: Repo) => days.at(-1)?.day ?? "";
  const runs = ({ days }: Repo) => days.reduce((sum, day) => sum + day.runs, 0);
  return (a: Repo, b: Repo) =>
    Number(running.has(b.id)) - Number(running.has(a.id)) ||
    Number(b.mainState === "failed") - Number(a.mainState === "failed") ||
    last(b).localeCompare(last(a)) ||
    runs(b) - runs(a);
}

/** How a project is called: as short as tells it from the others. */
export function namesOf(repos: readonly Repo[]): Map<string, string> {
  const ways: ((repo: Repo) => string)[] = [
    ({ name }) => name,
    ({ name, group }) => `${topOf(group)}/${name}`,
    ({ name, group }) => `${group.split("/").at(-1)}/${name}`,
    ({ name, group }) => `${topOf(group)}/${group.split("/").slice(1).join("/")}/${name}`,
    ({ id }) => id,
  ];
  const names = new Map<string, string>();
  let left = [...repos];
  for (const way of ways) {
    const same = Map.groupBy(left, way);
    left = [];
    for (const [name, some] of same) {
      const [only] = some;
      if (some.length === 1 && only) names.set(only.id, name);
      else left.push(...some);
    }
  }
  return names;
}
/** Some number their groups: "12-tools" is "tools". */
const topOf = (group: string) => (group.split("/")[0] ?? "").replace(/^\d+-/, "");
