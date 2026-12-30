import { each, type Forge, type ForgeChange, groupsOf, type Merge, type RepoInfo, type Run, type RunTool, type Stage, type State, time } from "./forge.ts";
import { ToolError } from "./tools.ts";

const ENDS: Record<string, State> = { success: "passed", failure: "failed", timed_out: "failed", startup_failure: "failed" };
const stateOf = (status: string, conclusion: string | null): State =>
  status === "completed" ? (ENDS[conclusion ?? ""] ?? "skipped") : status === "in_progress" ? "running" : "waiting";

const CHECKS: Record<string, State> = { SUCCESS: "passed", FAILURE: "failed", ERROR: "failed", PENDING: "running", EXPECTED: "waiting" };
const CHANGE = `number title url isDraft mergeable mergeStateStatus reviewDecision updatedAt headRefName baseRefName headRefOid author{__typename login}
  repository{nameWithOwner viewerPermission} reviewThreads(first:50){nodes{isResolved}}
  commits(last:1){nodes{commit{statusCheckRollup{state contexts(first:50){nodes{...on CheckRun{name conclusion}}}}}}}`;
type Nodes<T> = { nodes: T[] };
type ChangeAnswer = {
  number: number;
  title: string;
  url: string;
  isDraft: boolean;
  mergeable: "MERGEABLE" | "CONFLICTING" | "UNKNOWN";
  mergeStateStatus: string;
  reviewDecision: string | null;
  updatedAt: string;
  headRefName: string;
  baseRefName: string;
  headRefOid: string;
  author: { __typename: string; login: string } | null;
  repository: { nameWithOwner: string; viewerPermission: string | null };
  reviewThreads: Nodes<{ isResolved: boolean }>;
  commits: Nodes<{ commit: { statusCheckRollup: { state: string; contexts: Nodes<{ name?: string; conclusion?: string | null }> } | null } }>;
};
const CAN_PUSH = ["ADMIN", "MAINTAIN", "WRITE"];

function mergeOf(it: ChangeAnswer): Merge {
  if (it.mergeable === "CONFLICTING") return "conflict";
  if (it.reviewDecision === "CHANGES_REQUESTED" || it.reviewThreads.nodes.some(({ isResolved }) => !isResolved)) return "threads";
  // Somebody else has to merge it.
  if (it.reviewDecision === "REVIEW_REQUIRED" || !CAN_PUSH.includes(it.repository.viewerPermission ?? "")) return "approval";
  if (it.mergeStateStatus === "BEHIND") return "rebase";
  if (it.mergeable === "UNKNOWN" || it.mergeStateStatus === "UNKNOWN") return "checking";
  return it.mergeStateStatus === "BLOCKED" ? "blocked" : "ready";
}

function changeOf(it: ChangeAnswer): ForgeChange {
  const checks = it.commits.nodes[0]?.commit.statusCheckRollup ?? null;
  return {
    repo: it.repository.nameWithOwner,
    number: it.number,
    title: it.title,
    url: it.url,
    branch: it.headRefName,
    target: it.baseRefName,
    author: it.author?.login ?? "",
    login: it.author?.login ?? "",
    bot: it.author?.__typename === "Bot",
    draft: it.isDraft,
    merge: mergeOf(it),
    head: it.headRefOid,
    pipeline: checks ? it.headRefOid : "",
    state: checks ? (CHECKS[checks.state] ?? "skipped") : "none",
    failedJob: checks?.contexts.nodes.find(({ conclusion }) => conclusion === "FAILURE" || conclusion === "TIMED_OUT")?.name ?? "",
    updatedAt: time(it.updatedAt),
  };
}

type RunAnswer = {
  id: number;
  name: string | null;
  event: string;
  head_sha: string;
  head_branch: string | null;
  status: string;
  conclusion: string | null;
  created_at: string;
  run_started_at: string | null;
  html_url: string;
};
const runOf = (it: RunAnswer): Run => ({
  id: String(it.id),
  // All workflows of one commit are one pipeline.
  pipeline: it.head_sha,
  state: stateOf(it.status, it.conclusion),
  ref: it.head_branch ?? "",
  at: time(it.created_at),
});
const RECENT = 50;
const MONTH = 28 * 86_400_000;

export function github(host: string, run: RunTool): Forge {
  const rest = async <T>(path: string, ...more: string[]): Promise<T> =>
    JSON.parse((await run("gh", ["api", "--hostname", host, path, ...more])) || "null") as T;
  const ask = async <T>(query: string): Promise<T> => {
    const answer = await rest<{ data?: T; errors?: { message: string }[] }>("graphql", "-f", `query=${query}`);
    if (!answer.data) throw new Error(answer.errors?.[0]?.message ?? "GitHub gave no answer");
    return answer.data;
  };
  const named = (path: string) => {
    const [owner, name] = path.split("/");
    return `repository(owner:${JSON.stringify(owner)},name:${JSON.stringify(name)})`;
  };
  /** The runs last seen of each commit: what `recent` read need not be asked again. */
  const seen = new Map<string, RunAnswer[]>();
  const see = (repo: string, runs: readonly RunAnswer[]) => {
    for (const key of seen.keys()) if (key.startsWith(`${repo} `)) seen.delete(key);
    for (const [sha, some] of Map.groupBy(runs, (it) => it.head_sha)) seen.set(`${repo} ${sha}`, some);
    // The oldest run read may have others of its commit behind it.
    const last = runs.at(-1);
    if (last && runs.length >= RECENT) seen.delete(`${repo} ${last.head_sha}`);
  };
  /** The newest run of each workflow for a commit. */
  const runsOf = async (repo: string, sha: string) => {
    const runs =
      seen.get(`${repo} ${sha}`) ?? (await rest<{ workflow_runs: RunAnswer[] }>(`repos/${repo}/actions/runs?head_sha=${sha}&per_page=50`)).workflow_runs;
    const newest = new Map<string, RunAnswer>();
    for (const it of runs) if (!newest.has(`${it.name} ${it.event}`)) newest.set(`${it.name} ${it.event}`, it);
    return [...newest.values()];
  };

  return {
    tool: "gh",
    login: async () => (await rest<{ login: string }>("user")).login,
    repos: async (paths) => {
      type Answer = Record<
        string,
        {
          nameWithOwner: string;
          url: string;
          isArchived: boolean;
          viewerPermission: string | null;
          pushedAt: string | null;
          defaultBranchRef: { name: string } | null;
        } | null
      >;
      const answers = await each(groupsOf(paths, 25), 8, (some) =>
        ask<Answer>(
          `query{${some.map((path, at) => `r${at}:${named(path)}{nameWithOwner url isArchived viewerPermission pushedAt defaultBranchRef{name}}`).join(" ")}}`,
        ),
      );
      const found = answers.flatMap((answer) => Object.values(answer)).filter((it) => it !== null && !it.isArchived) as NonNullable<Answer[string]>[];
      return [
        ...new Map(
          found.map((it): [string, RepoInfo] => [
            it.nameWithOwner,
            {
              path: it.nameWithOwner,
              url: it.url,
              main: it.defaultBranchRef?.name ?? "main",
              canPush: CAN_PUSH.includes(it.viewerPermission ?? ""),
              pushedAt: time(it.pushedAt),
            },
          ]),
        ).values(),
      ];
    },
    history: async (repos, since, found) => {
      const from = encodeURIComponent(`>=${new Date(since).toISOString()}`);
      const page = (repo: string, at: number) =>
        rest<{ total_count: number; workflow_runs: RunAnswer[] }>(`repos/${repo}/actions/runs?created=${from}&per_page=100&page=${at}`);
      await each(repos, 8, async (repo) => {
        const first = await page(repo, 1).catch((error) => {
          // Actions can be off there.
          if (error instanceof ToolError && error.why === "refused") return { total_count: 0, workflow_runs: [] };
          throw error;
        });
        // GitHub gives a thousand at most.
        const pages = Math.min(10, Math.ceil(first.total_count / 100));
        found(repo, first.workflow_runs.map(runOf), pages <= 1);
        if (pages <= 1) return;
        const more = await Promise.all(Array.from({ length: pages - 1 }, (_, at) => page(repo, at + 2)));
        found(
          repo,
          more.flatMap(({ workflow_runs }) => workflow_runs.map(runOf)),
          true,
        );
      });
    },
    recent: async (repos) => {
      // GitHub can't be asked for what changed since. A repository nobody pushes to runs nothing worth a call each time.
      const active = repos.filter(({ pushedAt }) => Date.now() - pushedAt < MONTH);
      const found = await each(active, 6, async ({ path }) => {
        const { workflow_runs } = await rest<{ workflow_runs: RunAnswer[] }>(`repos/${path}/actions/runs?per_page=${RECENT}`);
        see(path, workflow_runs);
        return [path, workflow_runs.map(runOf)] as const;
      });
      return new Map(found);
    },
    mine: async () => {
      type Answer = { viewer: { pullRequests: Nodes<ChangeAnswer> }; search: Nodes<ChangeAnswer> };
      const { viewer, search } = await ask<Answer>(
        `query{viewer{pullRequests(states:OPEN,first:50,orderBy:{field:UPDATED_AT,direction:DESC}){nodes{${CHANGE}}}} search(query:"is:pr is:open archived:false review-requested:@me",type:ISSUE,first:50){nodes{...on PullRequest{${CHANGE}}}}}`,
      );
      return { authored: viewer.pullRequests.nodes.map(changeOf), review: search.nodes.map(changeOf) };
    },
    open: async (repos) => {
      type Answer = Record<string, { pullRequests: Nodes<ChangeAnswer> } | null>;
      const answers = await each(groupsOf(repos, 5), 6, (some) =>
        ask<Answer>(
          `query{${some.map((path, at) => `r${at}:${named(path)}{pullRequests(states:OPEN,first:50,orderBy:{field:UPDATED_AT,direction:DESC}){nodes{${CHANGE}}}}`).join(" ")}}`,
        ),
      );
      return answers.flatMap((answer) => Object.values(answer).flatMap((it) => (it?.pullRequests.nodes ?? []).map(changeOf)));
    },
    pipeline: async (repo, sha) => {
      const runs = await runsOf(repo, sha);
      if (runs.length === 0) throw new Error("GitHub has no workflow for this commit");
      type JobAnswer = {
        id: number;
        name: string;
        html_url: string;
        status: string;
        conclusion: string | null;
        started_at: string | null;
        completed_at: string | null;
      };
      const stages = await each(runs, 4, async (it): Promise<Stage> => {
        const { jobs } = await rest<{ jobs: JobAnswer[] }>(`repos/${repo}/actions/runs/${it.id}/jobs?per_page=100`);
        return {
          name: it.name ?? it.event,
          jobs: jobs.map((job) => ({
            id: String(job.id),
            name: job.name,
            url: job.html_url,
            state: stateOf(job.status, job.conclusion),
            seconds: job.completed_at ? Math.max(0, (time(job.completed_at) - time(job.started_at)) / 1000) : 0,
            startedAt: time(job.started_at),
          })),
        };
      });
      const shown = runs.find((it) => stateOf(it.status, it.conclusion) === "failed") ?? (runs[0] as RunAnswer);
      return {
        url: shown.html_url,
        startedAt: Math.min(...runs.map((it) => time(it.run_started_at ?? it.created_at))),
        stages: stages.filter(({ jobs }) => jobs.length > 0),
      };
    },
    log: async (repo, job) => {
      const path = `repos/${repo}/actions/jobs/${Number(job)}/logs`;
      // A log has colours, which `gh` only gives when told to; before it had that option it just gave them.
      return run("gh", ["api", "--hostname", host, "--allow-escape-sequences", path]).catch((error) => {
        if (/unknown flag/.test(String(error))) return run("gh", ["api", "--hostname", host, path]);
        throw error;
      });
    },
    merge: async ({ repo, number, head }) => {
      // The way people last merged there, which is what GitHub's own button does.
      const { repository } = await ask<{ repository: { viewerDefaultMergeMethod: string } }>(`query{${named(repo)}{viewerDefaultMergeMethod}}`);
      await rest(
        `repos/${repo}/pulls/${number}/merge`,
        "--method",
        "PUT",
        "-f",
        `sha=${head}`,
        "-f",
        `merge_method=${repository.viewerDefaultMergeMethod.toLowerCase()}`,
      );
    },
    rebase: async ({ repo, number, head }) => {
      await rest(`repos/${repo}/pulls/${number}/update-branch`, "--method", "PUT", "-f", `expected_head_sha=${head}`);
    },
    retry: async (repo, sha) => {
      seen.delete(`${repo} ${sha}`);
      const failed = (await runsOf(repo, sha)).filter((it) => stateOf(it.status, it.conclusion) === "failed");
      await each(failed, 4, (it) => rest(`repos/${repo}/actions/runs/${it.id}/rerun-failed-jobs`, "--method", "POST"));
    },
  };
}
