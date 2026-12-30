// Keeps what the page shows: reads the sites again when a page asks, no more often than each part changes.
import type { Change, Day, Problem, Repo, Running, Snapshot, StageShown } from "../contract.ts";
import type { Clone } from "./folders.ts";
import { each, type Forge, type ForgeChange, type Pipeline, type RepoInfo, type Run } from "./forge.ts";
import { mergeRequestOf } from "./gitlab.ts";
import { endOfLog } from "./log.ts";
import { SiteError } from "./request.ts";

export const DAYS = 28;
const DAY_MS = 86_400_000;
const MONTH = 30 * DAY_MS;
const MINUTE = 60_000;
/** How old each part may get: your own changes and what runs, everybody's open changes, and which repositories there are. */
const FRESH = { now: 10_000, open: 5 * MINUTE, repos: 15 * MINUTE };
const RUNNING_SHOWN = 12;
const READ_AHEAD = 12;
/** One pipeline of a big project has a hundred jobs. */
const LOGS_AHEAD = 30;
const LOGS_AT_ONCE = 6;
const LOGS_KEPT = 1000;
/** After this long, what changed is read as history: it can be more than one answer holds. */
const GAP = 30 * MINUTE;
/** A run can end this long after it was made. */
const LONGEST_RUN = 6 * 60 * MINUTE;
const TOLD_EVERY = 100;
const SAVED_EVERY = MINUTE;

type Site = {
  readonly host: string;
  /** What the remotes of the projects name there. */
  readonly paths: readonly string[];
  readonly forge: Forge;
  login: string;
  repos: Map<string, RepoInfo>;
  readonly runs: Map<string, Map<string, Run>>;
  /** The repositories whose runs of all days are read. */
  readonly whole: Set<string>;
  authored: ForgeChange[];
  review: ForgeChange[];
  open: ForgeChange[];
  running: Running[];
  /** The job that broke a main branch, by pipeline. */
  readonly broken: Map<string, string>;
  /** When each part was last asked for. */
  readonly asked: Record<keyof typeof FRESH, number>;
  /** Up to when the runs are known, and when everything was last read. */
  runsAt: number;
  readAt: number;
};
type Answer = { readonly url: string; readonly stages: StageShown[] };
type JobLog = { readonly job: string; readonly log: string };
type Options = {
  readonly forgeOf: (host: string) => Forge;
  readonly now?: () => number;
  /** Keeps what was read, so that the page has something to show right after a start. */
  readonly cache?: { load(): Promise<string>; save(text: string): Promise<void> };
};
type Clones = () => Promise<readonly Clone[]>;

const hasEnded = (state: Run["state"] | undefined) => state === "passed" || state === "failed" || state === "allowed";
const active = ({ state }: Run) => state === "running" || state === "waiting";
const keyOf = (host: string, path: string) => `${host}/${path}`;

/** The day of a time, here: "2027-01-05". */
export function dayOf(at: number): string {
  const date = new Date(at);
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((part) => String(part).padStart(2, "0")).join("-");
}

export function daysOf(runs: Iterable<Run>, now: number): Day[] {
  const first = dayOf(now - (DAYS - 1) * DAY_MS);
  const days = new Map<string, { day: string; runs: number; passed: number; failed: number }>();
  for (const { at, state } of runs) {
    const day = dayOf(at);
    if (day < first) continue;
    const it = days.get(day) ?? { day, runs: 0, passed: 0, failed: 0 };
    days.set(day, it);
    it.runs++;
    if (state === "passed") it.passed++;
    if (state === "failed") it.failed++;
  }
  return [...days.values()].sort((a, b) => a.day.localeCompare(b.day));
}

/** How the newest pipeline of a branch ended: one that still runs says nothing yet. */
export function lastOf(runs: Iterable<Run>, ref: string): { state: "passed" | "failed" | "none"; pipeline: string; at: number } {
  const ended = [...runs].filter((run) => run.ref === ref && (run.state === "passed" || run.state === "failed")).sort((a, b) => b.at - a.at);
  const newest = ended[0];
  if (!newest) return { state: "none", pipeline: "", at: 0 };
  const failed = ended.some(({ pipeline, state }) => pipeline === newest.pipeline && state === "failed");
  return { state: failed ? "failed" : "passed", pipeline: newest.pipeline, at: newest.at };
}

/** What is kept between starts. The runs are lists, as there are thousands. */
type Kept = Pick<Site, "host" | "paths" | "login" | "authored" | "review" | "open" | "runsAt" | "readAt"> & {
  readonly repos: RepoInfo[];
  readonly whole: string[];
  readonly broken: [string, string][];
  readonly runs: [string, [string, string, Run["state"], string, number][]][];
};
const KEPT = 3;

export function createReader({ forgeOf, now = Date.now, cache }: Options) {
  const sites = new Map<string, Site>();
  let folders: readonly Clone[] = [];
  let looking: ReturnType<Clones> | undefined;
  let problems: Problem[] = [];
  let snapshot: Snapshot = { repos: [], changes: [], running: [], problems: [], checkedAt: 0 };
  let done = false;
  const stages = new Map<string, Promise<Pipeline>>();
  const answers = new Map<string, Promise<Answer>>();
  const listeners = new Set<(snapshot: Snapshot) => void>();
  /** The sites being read now, and when one that has no answer was last asked. */
  const reading = new Map<string, Promise<void>>();
  const failed = new Map<string, number>();
  let loading: Promise<void> | undefined;
  let telling: ReturnType<typeof setTimeout> | undefined;
  let savedAt = Number.NEGATIVE_INFINITY;

  const publish = () => {
    clearTimeout(telling);
    telling = undefined;
    snapshot = shown();
    for (const tell of listeners) {
      try {
        tell(snapshot);
      } catch {
        // It is gone, as when the plugin was loaded anew: this is often a timer, where nobody would catch it.
        listeners.delete(tell);
      }
    }
  };
  /** Soon: what comes in together is told together. */
  const publishSoon = () => {
    telling ??= setTimeout(publish, TOLD_EVERY);
  };

  function repoOf(site: Site, { path, url, main }: RepoInfo): Repo {
    const runs = [...(site.runs.get(path)?.values() ?? [])];
    const { state, pipeline, at } = lastOf(runs, main);
    return {
      id: keyOf(site.host, path),
      name: path.slice(path.lastIndexOf("/") + 1),
      group: path.split("/").slice(0, -1).join("/"),
      url,
      main,
      mainState: state,
      mainPipeline: pipeline,
      mainAt: at,
      mainJob: site.broken.get(pipeline) ?? "",
      days: daysOf(runs, now()),
    };
  }

  function shown(): Snapshot {
    const changes: Change[] = [];
    const repos: Repo[] = [];
    for (const site of sites.values()) {
      const { host, repos: known, authored, review, open, login } = site;
      const all = new Map([...open, ...review, ...authored].map((it) => [`${it.repo} ${it.number}`, it]));
      const reviewed = new Set(review.map((it) => `${it.repo} ${it.number}`));
      for (const [key, it] of all) {
        const { head: _, login: by, repo, ...rest } = it;
        changes.push({
          ...rest,
          id: `${keyOf(host, repo)}#${it.number}`,
          repo: keyOf(host, repo),
          mine: by === login,
          review: reviewed.has(key) && by !== login,
        });
      }
      for (const it of known.values()) repos.push(repoOf(site, it));
    }
    const readAt = Math.max(0, ...[...sites.values()].map((site) => site.readAt));
    return { repos, changes, problems, running: [...sites.values()].flatMap(({ running }) => running), checkedAt: readAt || (done ? now() : 0) };
  }

  const folderOf = (host: string, path: string) => folders.find((it) => it.host === host && it.path.toLowerCase() === path.toLowerCase())?.folder ?? "";

  const keep = (site: Site, repo: string, runs: readonly Run[]) => {
    const kept = site.runs.get(repo) ?? new Map<string, Run>();
    site.runs.set(repo, kept);
    const oldest = now() - (DAYS + 1) * DAY_MS;
    for (const run of runs) {
      const before = kept.get(run.id);
      if (before?.state === run.state || run.at < oldest) continue;
      if (before) forget(site, repo, run.pipeline);
      kept.set(run.id, run);
    }
    for (const [id, { at }] of kept) if (at < oldest) kept.delete(id);
  };

  function solve(host: string) {
    if (problems.some((it) => it.host === host)) problems = problems.filter((it) => it.host !== host);
  }
  function report(problem: Problem) {
    problems = [...problems.filter(({ host }) => host !== problem.host), problem].sort((a, b) => a.host.localeCompare(b.host));
  }
  const whyOf = (error: unknown) => (error instanceof SiteError ? error.why : "unreachable");

  /** Reads one site: each part as soon as it can. A new one is in `sites` once it told its projects. */
  async function readSite(host: string, paths: readonly string[], manual: boolean) {
    const isNew = !sites.has(host);
    if (isNew && !manual && now() - (failed.get(host) ?? Number.NEGATIVE_INFINITY) < FRESH.repos) return;
    const it = sites.get(host) ?? siteOf(host, paths, forgeOf(host));
    const due = (part: keyof typeof FRESH) => {
      if (!manual && now() - it.asked[part] < FRESH[part]) return false;
      it.asked[part] = now();
      return true;
    };
    if (!due("now")) return;
    try {
      const repos = due("repos") ? readRepos(it) : undefined;
      // With projects to go on with, nothing waits for the list of them.
      const known = it.repos.size > 0 ? undefined : repos;
      const mine = readMine(it, known);
      const others = due("open");
      await Promise.all([
        repos,
        mine,
        (async () => {
          await known;
          await Promise.all([readRuns(it), others ? readOpen(it) : undefined]);
        })(),
      ]);
      it.readAt = now();
      solve(host);
      publishSoon();
      await Promise.all([readRunning(it), readBroken(it)]);
      publishSoon();
      readAhead(it);
    } catch (error) {
      const why = whyOf(error);
      if (sites.has(host)) {
        // The page keeps what it had, and says so.
        report({ host, why, repos: it.repos.size, known: true });
      } else {
        failed.set(host, now());
        // A site that is no GitLab or GitHub has a git remote too.
        if (why !== "refused" && /git(lab|hub)/.test(host)) report({ host, why, repos: paths.length, known: false });
      }
      publishSoon();
    }
  }

  const siteOf = (host: string, paths: readonly string[], forge: Forge, login = ""): Site => ({
    host,
    paths,
    forge,
    login,
    repos: new Map(),
    runs: new Map(),
    whole: new Set(),
    authored: [],
    review: [],
    open: [],
    running: [],
    broken: new Map(),
    asked: { now: Number.NEGATIVE_INFINITY, open: Number.NEGATIVE_INFINITY, repos: Number.NEGATIVE_INFINITY },
    runsAt: 0,
    readAt: 0,
  });

  async function readRepos(site: Site) {
    const { login, repos } = await site.forge.repos(site.paths);
    site.login = login;
    site.repos = new Map(repos.filter(({ canPush }) => canPush).map((it) => [it.path, it]));
    sites.set(site.host, site);
    publishSoon();
  }

  /** The site tells of all your changes: those outside the projects of Pi are left out. */
  async function readMine(site: Site, known: Promise<void> | undefined) {
    const [{ authored, review }] = await Promise.all([site.forge.mine(site.paths), known]);
    // By the name it has there too: the remote can have an older one.
    const inProject = ({ repo }: ForgeChange) => site.repos.has(repo) || folderOf(site.host, repo) !== "";
    site.authored = authored.filter(inProject);
    site.review = review.filter(inProject);
    publishSoon();
  }

  async function readOpen(site: Site) {
    site.open = await site.forge.open([...site.repos.keys()]);
    publishSoon();
  }

  /** What changed in the runs since the last time, and all runs of repositories that are new. */
  async function readRuns(site: Site) {
    const started = now();
    const known = [...site.repos.values()].filter(({ path }) => site.whole.has(path));
    const change = async () => {
      if (known.length === 0) return;
      if (started - site.runsAt > GAP)
        return site.forge.history(
          known.map(({ path }) => path),
          site.runsAt - LONGEST_RUN,
          (repo, runs) => took(site, repo, runs),
        );
      // A little earlier than the last time: their clock is another one.
      for (const [repo, runs] of await site.forge.recent(known, site.runsAt - 2 * MINUTE)) keep(site, repo, runs);
      publishSoon();
    };
    await Promise.all([change(), readHistory(site)]);
    site.runsAt = started;
  }

  const took = (site: Site, repo: string, runs: readonly Run[]) => {
    keep(site, repo, runs);
    publishSoon();
  };

  async function readHistory(site: Site) {
    const news = [...site.repos.keys()].filter((path) => !site.whole.has(path));
    if (news.length === 0) return;
    await site.forge.history(news, now() - DAYS * DAY_MS, (repo, runs) => took(site, repo, runs));
    for (const path of news) site.whole.add(path);
  }

  async function load() {
    try {
      const text = (await cache?.load()) ?? "";
      const { version, kept } = JSON.parse(text || "{}") as { version?: number; kept?: Kept[] };
      if (version !== KEPT || !kept) return;
      for (const { host, paths, login, repos, runs, whole, authored, review, open, broken, runsAt, readAt } of kept) {
        if (now() - runsAt > DAYS * DAY_MS || sites.has(host)) continue;
        const site = siteOf(host, paths, forgeOf(host), login);
        Object.assign(site, { authored, review, open, runsAt, readAt, repos: new Map(repos.map((it) => [it.path, it])) });
        for (const [path, some] of runs) {
          keep(
            site,
            path,
            some.map(([id, pipeline, state, ref, at]) => ({ id, pipeline, state, ref, at })),
          );
        }
        for (const path of whole) site.whole.add(path);
        for (const [pipeline, job] of broken) site.broken.set(pipeline, job);
        sites.set(host, site);
      }
      snapshot = shown();
    } catch {
      // Only what was read before: it is read again.
      sites.clear();
    }
  }

  async function save() {
    if (!cache || now() - savedAt < SAVED_EVERY) return;
    savedAt = now();
    const kept = [...sites.values()].map(
      ({ host, paths, login, repos, runs, whole, authored, review, open, broken, runsAt, readAt }): Kept => ({
        host,
        paths,
        login,
        authored,
        review,
        open,
        runsAt,
        readAt,
        repos: [...repos.values()],
        whole: [...whole],
        broken: [...broken],
        runs: [...runs].map(([path, some]) => [path, [...some.values()].map(({ id, pipeline, state, ref, at }) => [id, pipeline, state, ref, at])]),
      }),
    );
    await cache.save(JSON.stringify({ version: KEPT, kept })).catch(() => {});
  }

  const pipelineOf = (site: Site, repo: string, pipeline: string) => {
    const key = `${keyOf(site.host, repo)} ${pipeline}`;
    const known = stages.get(key);
    if (known) return known;
    const asked = site.forge.pipeline(repo, pipeline);
    stages.set(key, asked);
    asked.catch(() => stages.delete(key));
    if (stages.size > 300) stages.delete(stages.keys().next().value as string);
    return asked;
  };
  const forget = (site: Site, repo: string, pipeline: string) => {
    stages.delete(`${keyOf(site.host, repo)} ${pipeline}`);
    answers.delete(`${keyOf(site.host, repo)} ${pipeline}`);
  };

  /** The jobs of a pipeline; kept once it has ended. */
  function answerOf(site: Site, repo: string, pipeline: string): Promise<Answer> {
    const key = `${keyOf(site.host, repo)} ${pipeline}`;
    const known = answers.get(key);
    if (known) return known;
    const asked = (async () => {
      const { url, stages } = await pipelineOf(site, repo, pipeline);
      const jobs = stages.flatMap((stage) => stage.jobs);
      see(site, repo, pipeline, jobs);
      if (jobs.some(({ state }) => state === "running" || state === "waiting")) forget(site, repo, pipeline);
      return { url, stages: stages.map(({ name, jobs }) => ({ name, jobs: jobs.map((job) => ({ ...job, usual: 0 })) })) };
    })();
    answers.set(key, asked);
    asked.catch(() => answers.delete(key));
    if (answers.size > 200) answers.delete(answers.keys().next().value as string);
    return asked;
  }

  /** The jobs a page can ask the log of, with their state: so that a log need not wait for its pipeline. */
  const seen = new Map<string, Run["state"]>();
  const logs = new Map<string, Promise<string>>();
  const jobKey = (site: Site, repo: string, pipeline: string, job: string) => `${keyOf(site.host, repo)} ${pipeline} ${job}`;

  function see(site: Site, repo: string, pipeline: string, jobs: readonly { readonly id: string; readonly state: Run["state"] }[]) {
    for (const { id, state } of jobs) {
      const key = jobKey(site, repo, pipeline, id);
      seen.delete(key);
      seen.set(key, state);
    }
    while (seen.size > 5000) seen.delete(seen.keys().next().value as string);
  }

  /** The end of a log. That of a job that ended never changes: a job that runs again gets another id. */
  function logOf(site: Site, repo: string, pipeline: string, job: string): Promise<string> {
    const key = `${keyOf(site.host, repo)} ${job}`;
    const known = logs.get(key);
    if (known) return known;
    const ended = hasEnded(seen.get(jobKey(site, repo, pipeline, job)));
    const asked = site.forge.log(repo, job).then(endOfLog);
    logs.set(key, asked);
    const drop = () => logs.delete(key);
    asked.then(ended ? undefined : drop, drop);
    if (logs.size > LOGS_KEPT) logs.delete(logs.keys().next().value as string);
    return asked;
  }

  /** Has ready what a person will most likely open: what is theirs or waits for them, and what broke. */
  function readAhead(site: Site) {
    const since = now() - MONTH;
    const changes = [...site.authored, ...site.review].filter(({ pipeline, updatedAt }) => pipeline !== "" && updatedAt > since);
    const mains = [...site.repos.values()].map(({ path, main }) => ({ repo: path, ...lastOf(site.runs.get(path)?.values() ?? [], main) }));
    const likely = [
      ...changes.filter(({ state }) => state === "failed"),
      ...mains.filter(({ state }) => state === "failed"),
      ...changes.filter(({ state }) => state === "passed"),
    ];
    void each(likely.slice(0, READ_AHEAD), 3, async ({ repo, pipeline }) => {
      const read = await answerOf(site, repo, pipeline).catch(() => undefined);
      const failed = read?.stages.flatMap(({ jobs }) => jobs).find(({ state }) => state === "failed");
      if (failed) await logOf(site, repo, pipeline, failed.id).catch(() => "");
    });
  }

  async function readRunning(site: Site) {
    const going = [...site.runs].flatMap(([repo, runs]) =>
      [...new Map([...runs.values()].filter(active).map((run) => [run.pipeline, run])).values()].map((run) => ({ repo, run })),
    );
    const changes = [...site.open, ...site.review, ...site.authored];
    const found = await each(going.sort((a, b) => b.run.at - a.run.at).slice(0, RUNNING_SHOWN), 6, async ({ repo, run }): Promise<Running | undefined> => {
      const pipeline = await site.forge.pipeline(repo, run.pipeline).catch(() => undefined);
      const jobs = pipeline?.stages.flatMap((stage) => stage.jobs);
      if (!pipeline || !jobs?.some(({ state }) => state === "running" || state === "waiting")) {
        // It ended, and nobody told: a run is not always among what changed last.
        const state = jobs?.some(({ state }) => state === "failed") ? "failed" : "passed";
        if (pipeline)
          keep(
            site,
            repo,
            [...(site.runs.get(repo)?.values() ?? [])].filter((it) => it.pipeline === run.pipeline && active(it)).map((it) => ({ ...it, state })),
          );
        return undefined;
      }
      see(site, repo, run.pipeline, jobs);
      const usual = await usualOf(site, repo, run);
      const number = mergeRequestOf(run.ref);
      const change = changes.findLast((it) => it.repo === repo && (it.pipeline === run.pipeline || (number > 0 && it.number === number)));
      return {
        repo: keyOf(site.host, repo),
        pipeline: run.pipeline,
        title: change?.title ?? run.ref,
        change: change ? `${keyOf(site.host, repo)}#${change.number}` : "",
        number: change?.number ?? number,
        mine: change !== undefined && change.login === site.login,
        url: pipeline.url,
        startedAt: pipeline.startedAt,
        stages: pipeline.stages.map(({ name, jobs }) => ({ name, jobs: jobs.map((job) => ({ ...job, usual: usual.get(job.name) ?? 0 })) })),
      };
    });
    site.running = found.filter((it) => it !== undefined);
  }

  async function readBroken(site: Site) {
    const mains = [...site.repos.values()].map(({ path, main }) => ({ path, ...lastOf(site.runs.get(path)?.values() ?? [], main) }));
    const news = mains.filter(({ state, pipeline }) => state === "failed" && !site.broken.has(pipeline));
    await each(news, 6, async ({ path, pipeline }) => {
      const read = await pipelineOf(site, path, pipeline).catch(() => undefined);
      const job = read?.stages.flatMap(({ jobs }) => jobs).find(({ state }) => state === "failed");
      if (job) site.broken.set(pipeline, job.name);
    });
  }

  /** How long each job took the last time that everything passed: on the same branch, else on a branch of the same kind. */
  async function usualOf(site: Site, repo: string, { ref }: Run): Promise<Map<string, number>> {
    const passed = [...(site.runs.get(repo)?.values() ?? [])].filter(({ state }) => state === "passed").sort((a, b) => b.at - a.at);
    const kind = (name: string) => mergeRequestOf(name) > 0;
    const like = passed.find((run) => run.ref === ref) ?? passed.find((run) => kind(run.ref) === kind(ref)) ?? passed[0];
    const before = like && (await pipelineOf(site, repo, like.pipeline).catch(() => undefined));
    return new Map(before?.stages.flatMap(({ jobs }) => jobs.filter(({ seconds }) => seconds > 0).map(({ name, seconds }) => [name, seconds] as const)));
  }

  async function readAll(manual: boolean, clones: Clones) {
    looking ??= clones().finally(() => {
      looking = undefined;
    });
    folders = await looking;
    const pathsOf = new Map(
      [...Map.groupBy(folders, ({ host }) => host)].map(([host, some]) => [
        host,
        [...new Map(some.map(({ path }) => [path.toLowerCase(), path])).values()].sort(),
      ]),
    );
    for (const { host, paths } of sites.values()) {
      if (pathsOf.get(host)?.join() === paths.join()) continue;
      // Its projects are others now: it starts anew, so that nothing stays of one that left.
      sites.delete(host);
      publishSoon();
    }
    problems = problems.filter(({ host }) => pathsOf.has(host));
    await Promise.all(
      [...pathsOf].map(([host, paths]) => {
        const key = `${host} ${paths.join()}`;
        const going = reading.get(key);
        if (going) return going;
        const read = readSite(host, paths, manual).finally(() => reading.delete(key));
        reading.set(key, read);
        return read;
      }),
    );
    done = true;
    publish();
    await save();
  }

  /** Where something the page names is, from what was read: nothing a page sends ends up in a request. */
  function placeOf(repo: string) {
    for (const site of sites.values()) {
      const path = repo.startsWith(`${site.host}/`) ? repo.slice(site.host.length + 1) : undefined;
      if (path && (site.repos.has(path) || [...site.authored, ...site.review].some((it) => it.repo === path))) return { site, path };
    }
    throw new Error("Pipelines: no such project");
  }
  function pipelineAt(repo: string, pipeline: string) {
    if (!/^\w+$/.test(pipeline)) throw new Error("Pipelines: no such pipeline");
    return placeOf(repo);
  }
  function changeOf(id: string) {
    for (const site of sites.values())
      for (const it of [...site.authored, ...site.review, ...site.open]) if (`${keyOf(site.host, it.repo)}#${it.number}` === id) return { site, change: it };
    throw new Error("Pipelines: no such change");
  }

  return {
    get snapshot() {
      return snapshot;
    },
    /** Reads what is due. `tell` hears first what is known, then of each part as it comes in. */
    async refresh(manual: boolean, tell: (snapshot: Snapshot) => void, clones: Clones): Promise<void> {
      const own = (snapshot: Snapshot) => tell(snapshot);
      listeners.add(own);
      try {
        loading ??= load();
        await loading;
        tell(snapshot);
        await readAll(manual, clones);
      } finally {
        listeners.delete(own);
      }
    },
    /** The jobs of a pipeline, with the log of the first that failed: that is what opens. */
    async pipeline(repo: string, pipeline: string): Promise<Answer & { readonly logs: JobLog[] }> {
      const { site, path } = pipelineAt(repo, pipeline);
      const { url, stages } = await answerOf(site, path, pipeline);
      const failed = stages.flatMap(({ jobs }) => jobs).find(({ state }) => state === "failed");
      return { url, stages, logs: failed ? [{ job: failed.id, log: await logOf(site, path, pipeline, failed.id).catch(() => "") }] : [] };
    },
    /** The end of the log of one job. */
    async log(repo: string, pipeline: string, job: string): Promise<string> {
      const { site, path } = pipelineAt(repo, pipeline);
      const known = () => seen.has(jobKey(site, path, pipeline, job));
      if (!known()) await answerOf(site, path, pipeline);
      if (!known()) throw new Error("Pipelines: no such job");
      return logOf(site, path, pipeline, job).catch(() => "");
    },
    /** The logs of all jobs that ended, for a page that shows them: the next press is on one of these. */
    async logs(repo: string, pipeline: string): Promise<JobLog[]> {
      const { site, path } = pipelineAt(repo, pipeline);
      const { stages } = await answerOf(site, path, pipeline);
      const ended = stages.flatMap(({ jobs }) => jobs).filter(({ state }) => hasEnded(state));
      const read = await each(ended.slice(0, LOGS_AHEAD), LOGS_AT_ONCE, async ({ id }) => {
        const log = await logOf(site, path, pipeline, id).catch(() => undefined);
        return log === undefined ? [] : [{ job: id, log }];
      });
      return read.flat();
    },
    /** The runs of one day, the newest first. */
    day(repo: string, day: string) {
      const { site, path } = placeOf(repo);
      return [...(site.runs.get(path)?.values() ?? [])]
        .filter(({ at }) => dayOf(at) === day)
        .sort((a, b) => b.at - a.at)
        .map(({ state, ref, at }) => ({ state, ref: mergeRequestOf(ref) > 0 ? `!${mergeRequestOf(ref)}` : ref, at }));
    },
    async merge(id: string) {
      const { site, change } = changeOf(id);
      await site.forge.merge(change);
      const without = (some: ForgeChange[]) => some.filter((it) => it.repo !== change.repo || it.number !== change.number);
      site.authored = without(site.authored);
      site.review = without(site.review);
      site.open = without(site.open);
      publish();
    },
    /** Merges the updates of bots that passed, one after the other; how many it could. */
    async mergeBots(repo: string): Promise<{ merged: number; left: number }> {
      const { site, path } = placeOf(repo);
      const ready = site.open.filter((it) => it.repo === path && it.bot && !it.draft && it.state === "passed" && it.merge !== "conflict");
      let merged = 0;
      for (const change of ready) {
        const done = await this.merge(`${keyOf(site.host, path)}#${change.number}`).then(
          () => true,
          () => false,
        );
        if (done) merged++;
      }
      return { merged, left: ready.length - merged };
    },
    async rebase(id: string) {
      const { site, change } = changeOf(id);
      await site.forge.rebase(change);
      site.asked.now = Number.NEGATIVE_INFINITY;
    },
    async retry(repo: string, pipeline: string) {
      const { site, path } = placeOf(repo);
      if (!/^\w+$/.test(pipeline)) throw new Error("Pipelines: no such pipeline");
      await site.forge.retry(path, pipeline);
      forget(site, path, pipeline);
      site.asked.now = Number.NEGATIVE_INFINITY;
    },
    /** Somebody just signed in there: what is known of it is due again. */
    signedIn(host: string) {
      failed.delete(host);
      solve(host);
      const site = sites.get(host);
      if (site) for (const part of ["now", "open", "repos"] as const) site.asked[part] = Number.NEGATIVE_INFINITY;
      publish();
    },
    /** What an agent needs to work on a change: where its code is on this computer, and the change itself. */
    work(repo: string, id: string) {
      const { site, path } = placeOf(repo);
      const folder = folderOf(site.host, path);
      const { change } = id === "" ? { change: undefined } : changeOf(id);
      return { folder, name: path.slice(path.lastIndexOf("/") + 1), main: site.repos.get(path)?.main ?? "main", change };
    },
  };
}
export type Reader = ReturnType<typeof createReader>;
