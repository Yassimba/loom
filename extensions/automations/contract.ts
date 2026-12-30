import {
  arr,
  bool,
  defineSummary,
  described,
  EpochMs,
  editor,
  type IdOf,
  int,
  lit,
  method,
  nul,
  obj,
  oneOf,
  opt,
  Server,
  Session,
  SessionId,
  type Static,
  str,
  union,
  viewer,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { messages } from "./messages.ts";
import { automations as plugin } from "./plugin.ts";
import { BODY_MAX } from "./src/payload.ts";

export const SET_TOOL = "set_automation";
export const MANAGE_TOOL = "manage_automations";

export const When = union([
  obj({ kind: lit("cron"), cron: str({ min: 1, max: 200 }), timezone: str({ min: 1, max: 100 }), webhook: opt(bool()) }),
  obj({ kind: lit("once"), at: EpochMs }),
  obj({ kind: lit("webhook") }),
]);

export const RunState = oneOf("connected", "checking", "working", "done", "quiet", "skipped", "failed");
export const RunFrom = oneOf("schedule", "webhook", "hand", "example");
export const Run = obj({ run: str(), from: RunFrom, state: RunState, text: str(), startedAt: EpochMs, endedAt: EpochMs });
export type Run = Static<typeof Run>;

export const Day = obj({ day: str(), done: int(), quiet: int(), skipped: int(), failed: int() });
export type Day = Static<typeof Day>;

export const WebhookAddress = obj({ url: str(), reach: oneOf("internet", "unknown", "local") });
const Data = str({ min: 1, max: BODY_MAX });
const Task = str({ min: 1, max: 20_000 });
const Check = str({ max: 10_000 });

export const AutomationSummary = defineSummary({
  version: 3,
  schema: obj({ phase: oneOf("waiting", "webhook", "paused", "done"), nextAt: opt(EpochMs), last: opt(RunState), when: opt(When) }),
  fields: [],
  migrate: (old) => old as never,
});
export type AutomationSummary = Static<typeof AutomationSummary.schema>;

export const AutomationKind = plugin.thing("automation", {
  version: 1,
  make: { atLeast: editor },
  state: { task: str(), check: str(), when: When, paused: bool(), nextAt: EpochMs, runs: arr(Run), days: arr(Day), planned: arr(str()) },
  methods: {
    change: method(obj({ task: opt(Task), check: opt(Check), when: opt(When) }), nul()),
    pause: method(obj({}), nul()),
    resume: method(obj({}), nul()),
    runNow: method(obj({}), nul()),
    again: method(obj({ run: str() }), nul()),
    example: method(obj({ data: Data }), nul()),
    data: method(obj({ run: str() }), obj({ data: str() })),
    address: method(obj({}), WebhookAddress),
  },
  ticks: {
    read: { label: messages.message("tickRead"), gives: ["task", "check", "when", "paused", "nextAt", "runs", "days", "planned"], atLeast: viewer },
    edit: {
      label: messages.message("tickEdit"),
      gives: ["read", "change", "pause", "resume", "runNow", "again", "example", "data", "address"],
      atLeast: editor,
    },
  },
  input: obj({ task: Task, check: opt(Check), when: When }),
  summary: AutomationSummary,
});
export type AutomationId = IdOf<typeof AutomationKind>;
export const AutomationId = str<AutomationId>();

export const AutomationView = plugin.view("automation");
export const OverviewView = plugin.view("overview");
export const OverviewKind = plugin.thing("overview", {
  version: 1,
  ticks: { read: { label: messages.message("tickOverview"), gives: [], atLeast: viewer } },
  input: obj({}),
  seed: { name: "Automations", input: {} },
});

export const AllAutomations = plugin.selection("all", { kinds: [AutomationKind], depth: "everything", sort: [{ by: "name", dir: "asc" }] });

export const Projects = plugin.selection("projects", { kinds: [Project], depth: "everything", sort: [{ by: "name", dir: "asc" }] });

export const AgentAutomation = obj({
  id: AutomationId,
  name: str(),
  task: str(),
  check: opt(str()),
  when: str(),
  paused: bool(),
  next: opt(str()),
  webhook: opt(obj({ url: str(), note: str() })),
  runs: arr(obj({ state: RunState, from: str(), started: str(), text: str() })),
});
export type AgentAutomation = Static<typeof AgentAutomation>;

export const AgentWhen = union([
  obj({ cron: str({ min: 1, max: 200 }), timezone: opt(str({ min: 1, max: 100 })), webhook: opt(lit(true)) }),
  obj({ at: str({ min: 1, max: 40 }) }),
  obj({ webhook: lit(true) }),
]);
export const SetArgs = {
  id: opt(str({ min: 1, max: 100 })),
  name: opt(described(str({ min: 1, max: 100 }), "Required for a new automation: a few words people recognise it by.")),
  task: opt(
    described(
      Task,
      "Required for a new automation: what to do in each run, where to look and how to report. Write it for someone who has not read this conversation.",
    ),
  ),
  when: opt(
    described(
      AgentWhen,
      'Required for a new automation. {"cron": "0 8 * * *"} repeats, in this computer\'s time zone unless you set `timezone` (like "Europe/Amsterdam"). ' +
        '{"at": "2027-01-05T09:00:00+01:00"} runs once. {"webhook": true} runs on each POST to the address in the answer. Connect the other service to it yourself if you can. ' +
        "To watch something, set both `cron` and `webhook`: a call only makes the check run now, and the schedule finds what calls missed.",
    ),
  ),
  check: opt(
    described(
      Check,
      "A shell command that finds out whether there is anything to do. If it finds nothing new, no model runs. Use one whenever a command can tell, and try it first. " +
        "Print one line for each thing that needs work now, worded the same each time: you get only the lines that were not there last time. It runs in this session's folder for at most 2 minutes, with a webhook's body in $AUTOMATION_EVENT. An empty string removes it.",
    ),
  ),
};
export const ManageArgs = {
  action: oneOf("list", "pause", "resume", "run", "delete"),
  id: opt(described(str({ min: 1, max: 100 }), `From \`list\` or ${SET_TOOL}. Required for every action except \`list\`.`)),
  data: opt(
    described(Data, "For `run`, if the automation starts only by webhook: the JSON to send, like the other service sends it. The task is done for real."),
  ),
};
export const ManageAnswer = obj({ automations: arr(AgentAutomation) });

export const AgentAutomations = plugin.remote("agents", {
  version: 1,
  params: {},
  hostAddress: () => Server(),
  admission: obj({ session: SessionId }),
  methods: {
    set: method(obj(SetArgs), AgentAutomation),
    manage: method(obj(ManageArgs), ManageAnswer),
  },
});

export const RunNote = obj({ automation: AutomationId, name: str(), from: RunFrom });
export type RunNote = Static<typeof RunNote>;
export const RunEntry = plugin.entry<RunNote>("run");

export const SessionRuns = plugin.remote("runs", {
  version: 1,
  params: { session: SessionId },
  hostAddress: ({ session }) => Session({ session }),
  admission: obj({}),
  methods: {
    check: method(obj({ command: str(), event: str() }), obj({ code: int(), output: str(), error: str() })),
    work: method(obj({ request: str(), note: RunNote, text: str(), data: opt(str()) }), obj({ answered: bool(), text: str() })),
  },
});
