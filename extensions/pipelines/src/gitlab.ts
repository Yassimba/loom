import { each, type Forge, type ForgeChange, groupsOf, type Job, type Merge, type Run, type RunTool, type State, time } from "./forge.ts";

const STATES: Record<string, State> = { success: "passed", failed: "failed", running: "running", canceling: "running" };
const WAITING = ["created", "pending", "preparing", "waiting_for_resource", "waiting_for_callback", "scheduled"];
const stateOf = (status: string): State => STATES[status.toLowerCase()] ?? (WAITING.includes(status.toLowerCase()) ? "waiting" : "skipped");

const MERGES: Record<string, Merge> = {
  MERGEABLE: "ready",
  CONFLICT: "conflict",
  NEED_REBASE: "rebase",
  DISCUSSIONS_NOT_RESOLVED: "threads",
  REQUESTED_CHANGES: "threads",
  NOT_APPROVED: "approval",
  UNCHECKED: "checking",
  CHECKING: "checking",
  PREPARING: "checking",
  APPROVALS_SYNCING: "checking",
};

const CHANGE = `nodes{iid title webUrl draft detailedMergeStatus updatedAt sourceBranch targetBranch diffHeadSha project{fullPath}
  author{name username bot} headPipeline{id status jobs(statuses:[FAILED],retried:false,first:10){nodes{name allowFailure}}}}`;
type ChangeAnswer = {
  iid: string;
  title: string;
  webUrl: string;
  draft: boolean;
  detailedMergeStatus: string;
  updatedAt: string;
  sourceBranch: string;
  targetBranch: string;
  diffHeadSha: string | null;
  project: { fullPath: string };
  author: { name: string; username: string; bot: boolean } | null;
  headPipeline: { id: string; status: string; jobs: Nodes<{ name: string; allowFailure: boolean }> | null } | null;
};
type Nodes<T> = { nodes: T[] };
type RunAnswer = { id: string; status: string; ref: string | null; createdAt: string };

const PAGES_AT_ONCE = 3;
const numberOf = (gid: string) => gid.slice(gid.lastIndexOf("/") + 1);
const BOT = /renovate|dependabot|\bbot\b|_bot_/i;

function changeOf(it: ChangeAnswer): ForgeChange {
  return {
    repo: it.project.fullPath,
    number: Number(it.iid),
    title: it.title.replace(/^(draft|wip): ?/i, ""),
    url: it.webUrl,
    branch: it.sourceBranch,
    target: it.targetBranch,
    author: it.author?.name ?? "",
    login: it.author?.username ?? "",
    bot: it.author !== null && (it.author.bot || BOT.test(it.author.username)),
    draft: it.draft,
    merge: MERGES[it.detailedMergeStatus] ?? "blocked",
    head: it.diffHeadSha ?? "",
    pipeline: it.headPipeline ? numberOf(it.headPipeline.id) : "",
    state: it.headPipeline ? stateOf(it.headPipeline.status) : "none",
    failedJob: it.headPipeline?.jobs?.nodes.find((job) => !job.allowFailure)?.name ?? "",
    updatedAt: time(it.updatedAt),
  };
}

const runOf = (it: RunAnswer): Run => ({
  id: numberOf(it.id),
  pipeline: numberOf(it.id),
  state: stateOf(it.status),
  ref: it.ref ?? "",
  at: time(it.createdAt),
});

/** The number of the merge request a pipeline ran for. */
export const mergeRequestOf = (ref: string) => Number(/^refs\/merge-requests\/(\d+)\//.exec(ref)?.[1] ?? 0);

export function gitlab(host: string, run: RunTool): Forge {
  const rest = async <T>(path: string, ...more: string[]): Promise<T> =>
    JSON.parse((await run("glab", ["api", "--hostname", host, path, ...more])) || "null") as T;
  const ask = async <T>(query: string): Promise<T> => {
    const answer = await rest<{ data?: T; errors?: { message: string }[] }>("graphql", "-f", `query=${query}`);
    if (!answer.data) throw new Error(answer.errors?.[0]?.message ?? "GitLab gave no answer");
    return answer.data;
  };
  const list = (items: readonly string[]) => JSON.stringify(items);
  const id = encodeURIComponent;
  const act = (method: string, path: string, ...fields: string[]) => rest(path, "--method", method, ...fields.flatMap((field) => ["-f", field]));
  let recheckedAt = 0;

  return {
    tool: "glab",
    login: async () => (await rest<{ username: string }>("user")).username,
    repos: async (paths) => {
      type Answer = {
        projects: Nodes<{
          fullPath: string;
          webUrl: string;
          archived: boolean;
          lastActivityAt: string;
          userPermissions: { pushCode: boolean };
          repository: { rootRef: string | null } | null;
        }>;
      };
      const answers = await each(groupsOf(paths, 25), 8, (some) =>
        ask<Answer>(
          `query{projects(fullPaths:${list(some)},first:25){nodes{fullPath webUrl archived lastActivityAt userPermissions{pushCode} repository{rootRef}}}}`,
        ),
      );
      return answers
        .flatMap(({ projects }) => projects.nodes)
        .filter(({ archived }) => !archived)
        .map((it) => ({
          path: it.fullPath,
          url: it.webUrl,
          main: it.repository?.rootRef ?? "main",
          canPush: it.userPermissions.pushCode,
          pushedAt: time(it.lastActivityAt),
        }));
    },
    history: async (repos, since, found) => {
      type Answer = { projects: Nodes<{ fullPath: string; pipelines: (Nodes<RunAnswer> & { pageInfo: { hasNextPage: boolean } }) | null }> };
      const from = new Date(since).toISOString();
      const busy: string[] = [];
      await each(groupsOf(repos, 10), 12, async (some) => {
        const { projects } = await ask<Answer>(
          `query{projects(fullPaths:${list(some)},first:10){nodes{fullPath pipelines(first:100,updatedAfter:${JSON.stringify(from)}){pageInfo{hasNextPage} nodes{id status ref createdAt}}}}}`,
        );
        for (const { fullPath, pipelines } of projects.nodes) {
          const more = pipelines?.pageInfo.hasNextPage ?? false;
          if (more) busy.push(fullPath);
          found(fullPath, (pipelines?.nodes ?? []).map(runOf), !more);
        }
      });
      type RestRun = { id: number; status: string; ref: string; created_at: string };
      const page = async (repo: string, at: number) => {
        const runs = await rest<RestRun[]>(`projects/${id(repo)}/pipelines?updated_after=${from}&per_page=100&page=${at}`);
        return runs.map((it) => runOf({ id: String(it.id), status: it.status, ref: it.ref, createdAt: it.created_at }));
      };
      await each(busy, 6, async (repo) => {
        // Nobody says how many pages there are: ask for a few at once, until one is not full.
        for (let first = 2, full = true; full && first < 26; first += PAGES_AT_ONCE) {
          const pages = await Promise.all(Array.from({ length: PAGES_AT_ONCE }, (_, at) => page(repo, first + at)));
          full = pages.every((runs) => runs.length === 100);
          found(repo, pages.flat(), !full);
        }
      });
    },
    recent: async (repos, since) => {
      type Answer = { projects: Nodes<{ fullPath: string; pipelines: Nodes<RunAnswer> | null }> };
      const answers = await each(groupsOf(repos, 25), 8, (some) =>
        ask<Answer>(
          `query{projects(fullPaths:${list(some.map(({ path }) => path))},first:25){nodes{fullPath pipelines(first:50,updatedAfter:${JSON.stringify(new Date(since).toISOString())}){nodes{id status ref createdAt}}}}}`,
        ),
      );
      return new Map(answers.flatMap(({ projects }) => projects.nodes.map((it) => [it.fullPath, (it.pipelines?.nodes ?? []).map(runOf)] as const)));
    },
    mine: async () => {
      type Answer = { currentUser: { authoredMergeRequests: Nodes<ChangeAnswer>; reviewRequestedMergeRequests: Nodes<ChangeAnswer> } };
      const { currentUser } = await ask<Answer>(
        `query{currentUser{authoredMergeRequests(state:opened,first:50,sort:UPDATED_DESC){${CHANGE}} reviewRequestedMergeRequests(state:opened,first:50,sort:UPDATED_DESC){${CHANGE}}}}`,
      );
      const authored = currentUser.authoredMergeRequests.nodes.map(changeOf);
      // GitLab only looks whether a quiet merge request can merge when somebody asks for it.
      if (authored.some(({ merge }) => merge === "checking") && Date.now() - recheckedAt > 600_000) {
        recheckedAt = Date.now();
        await rest("merge_requests?scope=created_by_me&state=opened&with_merge_status_recheck=true&per_page=100").catch(() => {});
      }
      return { authored, review: currentUser.reviewRequestedMergeRequests.nodes.map(changeOf) };
    },
    open: async (repos) => {
      type Answer = { projects: Nodes<{ mergeRequests: Nodes<ChangeAnswer> | null }> };
      const answers = await each(groupsOf(repos, 10), 12, (some) =>
        ask<Answer>(`query{projects(fullPaths:${list(some)},first:10){nodes{mergeRequests(state:opened,first:50,sort:UPDATED_DESC){${CHANGE}}}}}`),
      );
      return answers.flatMap(({ projects }) => projects.nodes.flatMap(({ mergeRequests }) => (mergeRequests?.nodes ?? []).map(changeOf)));
    },
    pipeline: async (repo, pipeline) => {
      type JobAnswer = {
        id: string;
        name: string;
        status: string;
        duration: number | null;
        startedAt: string | null;
        allowFailure: boolean;
        stage: { name: string } | null;
      };
      type Answer = {
        project: {
          pipeline: { path: string; startedAt: string | null; createdAt: string; stages: Nodes<{ name: string }>; jobs: Nodes<JobAnswer> } | null;
        } | null;
      };
      const { project } = await ask<Answer>(
        `query{project(fullPath:${JSON.stringify(repo)}){pipeline(id:"gid://gitlab/Ci::Pipeline/${Number(pipeline)}"){path startedAt createdAt stages(first:50){nodes{name}} jobs(retried:false,first:100){nodes{id name status duration startedAt allowFailure stage{name}}}}}}`,
      );
      if (!project?.pipeline) throw new Error("GitLab no longer has this pipeline");
      const { path, startedAt, createdAt, stages, jobs } = project.pipeline;
      const jobOf = (it: JobAnswer): Job => {
        const state = stateOf(it.status);
        return {
          id: numberOf(it.id),
          name: it.name,
          url: `https://${host}/${repo}/-/jobs/${numberOf(it.id)}`,
          state: state === "failed" && it.allowFailure ? "allowed" : state,
          seconds: it.duration ?? 0,
          startedAt: time(it.startedAt),
        };
      };
      return {
        url: `https://${host}${path}`,
        startedAt: time(startedAt ?? createdAt),
        stages: stages.nodes
          .map(({ name }) => ({ name, jobs: jobs.nodes.filter(({ stage }) => stage?.name === name).map(jobOf) }))
          .filter(({ jobs }) => jobs.length > 0),
      };
    },
    log: (repo, job) => run("glab", ["api", "--hostname", host, `projects/${id(repo)}/jobs/${Number(job)}/trace`]),
    merge: async ({ repo, number, head }) => {
      // With the commit the page showed, so that nothing newer gets merged unseen.
      await act("PUT", `projects/${id(repo)}/merge_requests/${number}/merge`, `sha=${head}`);
    },
    rebase: async ({ repo, number }) => {
      await act("PUT", `projects/${id(repo)}/merge_requests/${number}/rebase`);
    },
    retry: async (repo, pipeline) => {
      await act("POST", `projects/${id(repo)}/pipelines/${Number(pipeline)}/retry`);
    },
  };
}
