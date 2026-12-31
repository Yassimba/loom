import { arr, bool, int, method, num, obj, oneOf, Server, type Static, str, viewer, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { messages } from "./messages.ts";
import { pipelines as plugin } from "./plugin.ts";

export const RunState = oneOf("passed", "failed", "allowed", "running", "waiting", "skipped");
export type RunState = Static<typeof RunState>;

export const JobShown = obj({
  id: str(),
  name: str(),
  url: str(),
  state: RunState,
  seconds: num(),
  startedAt: num(),
  usual: num(),
});
export const StageShown = obj({ name: str(), jobs: arr(JobShown) });
export type StageShown = Static<typeof StageShown>;

export const Day = obj({ day: str(), runs: int(), passed: int(), failed: int() });
export type Day = Static<typeof Day>;

export const Repo = obj({
  id: str(),
  name: str(),
  group: str(),
  url: str(),
  main: str(),
  mainState: oneOf("passed", "failed", "none"),
  mainPipeline: str(),
  mainAt: num(),
  mainJob: str(),
  days: arr(Day),
});
export type Repo = Static<typeof Repo>;

export const Change = obj({
  id: str(),
  repo: str(),
  number: int(),
  title: str(),
  url: str(),
  branch: str(),
  target: str(),
  author: str(),
  bot: bool(),
  mine: bool(),
  review: bool(),
  draft: bool(),
  merge: oneOf("ready", "conflict", "rebase", "threads", "approval", "checking", "blocked"),
  pipeline: str(),
  state: oneOf("passed", "failed", "allowed", "running", "waiting", "skipped", "none"),
  failedJob: str(),
  updatedAt: num(),
});
export type Change = Static<typeof Change>;

export const Running = obj({
  repo: str(),
  pipeline: str(),
  title: str(),
  change: str(),
  number: int(),
  mine: bool(),
  url: str(),
  startedAt: num(),
  stages: arr(StageShown),
});
export type Running = Static<typeof Running>;

export const Problem = obj({
  host: str(),
  why: oneOf("signedOut", "refused", "unreachable"),
  repos: int(),
  known: bool(),
});
export type Problem = Static<typeof Problem>;

const SNAPSHOT = { repos: arr(Repo), changes: arr(Change), running: arr(Running), problems: arr(Problem), checkedAt: num() };
export const Snapshot = obj(SNAPSHOT);
export type Snapshot = Static<typeof Snapshot>;

const JobLog = obj({ job: str(), log: str() });
const Id = str({ min: 1, max: 500 });

export const Pipelines = plugin.remote("pipelines", {
  version: 1,
  params: {},
  hostAddress: () => Server(),
  admission: obj({}),
  state: SNAPSHOT,
  methods: {
    refresh: method(obj({ manual: bool() })),
    connect: method(obj({ host: Id, token: str({ min: 1, max: 1000 }) })),
    pipeline: method(obj({ repo: Id, pipeline: Id }), obj({ url: str(), stages: arr(StageShown), logs: arr(JobLog) })),
    log: method(obj({ repo: Id, pipeline: Id, job: Id }), obj({ log: str() })),
    logs: method(obj({ repo: Id, pipeline: Id }), obj({ logs: arr(JobLog) })),
    day: method(obj({ repo: Id, day: Id }), obj({ runs: arr(obj({ state: RunState, ref: str(), at: num() })) })),
    merge: method(obj({ change: Id })),
    mergeBots: method(obj({ repo: Id }), obj({ merged: int(), left: int() })),
    rebase: method(obj({ change: Id })),
    rerun: method(obj({ repo: Id, pipeline: Id })),
    askPi: method(
      obj({ repo: Id, change: str({ max: 500 }), pipeline: str({ max: 500 }), about: oneOf("failure", "conflict") }),
      obj({ session: WorkspaceId }),
    ),
  },
});

export const PageView = plugin.view("page");
export const PageKind = plugin.thing("page", {
  version: 1,
  ticks: { read: { label: messages.message("tickRead"), gives: [], atLeast: viewer } },
  input: obj({}),
  seed: { name: "Pipelines", input: {} },
});

export const Projects = plugin.selection("projects", { kinds: [Project], depth: "everything", sort: [{ by: "name", dir: "asc" }] });
