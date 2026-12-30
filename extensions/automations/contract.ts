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

/** `connected`: the other service said hello, and no agent started. */
export const RunState = oneOf("connected", "checking", "working", "done", "quiet", "skipped", "failed");
export const RunFrom = oneOf("schedule", "webhook", "hand", "example");
/** One run. `text` is the start of the report, or why it failed. `endedAt` is 0 while it goes on. */
export const Run = obj({ run: str(), from: RunFrom, state: RunState, text: str(), startedAt: EpochMs, endedAt: EpochMs });
export type Run = Static<typeof Run>;

/** How the runs of one day went. `day` is "2027-01-05" in the time of Pi's computer. */
export const Day = obj({ day: str(), done: int(), quiet: int(), skipped: int(), failed: int() });
export type Day = Static<typeof Day>;

/** What a webhook is called with. */
const Data = str({ min: 1, max: BODY_MAX });
const Task = str({ min: 1, max: 20_000 });
/** A shell command; empty for none. */
const Check = str({ max: 10_000 });

/** What a list shows of an automation. */
export const AutomationSummary = defineSummary({
  version: 3,
  schema: obj({ phase: oneOf("waiting", "webhook", "paused", "done"), nextAt: opt(EpochMs), last: opt(RunState), when: opt(When) }),
  fields: [],
  // It is written anew at every start.
  migrate: (old) => old as never,
});
export type AutomationSummary = Static<typeof AutomationSummary.schema>;

export const AutomationKind = plugin.thing("automation", {
  version: 1,
  make: { atLeast: editor },
  /** `nextAt` is 0 when no run is planned; `planned` are the days of the coming week that have one. */
  state: { task: str(), check: str(), when: When, paused: bool(), nextAt: EpochMs, runs: arr(Run), days: arr(Day), planned: arr(str()) },
  methods: {
    change: method(obj({ task: opt(Task), check: opt(Check), when: opt(When) }), nul()),
    pause: method(obj({}), nul()),
    resume: method(obj({}), nul()),
    runNow: method(obj({}), nul()),
    /** Runs a finished run again, with the same webhook data. */
    again: method(obj({ run: str() }), nul()),
    /** Calls its webhook with `data` (JSON), the way another service does: the run does its task for real. */
    example: method(obj({ data: Data }), nul()),
    /** What the webhook was called with to start `run`; empty when that is no longer kept. */
    data: method(obj({ run: str() }), obj({ data: str() })),
    /** Where a webhook is called. `public`: other computers can reach it. */
    address: method(obj({}), obj({ url: str(), public: bool() })),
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

/** One automation, beside its chat. */
export const AutomationView = plugin.view("automation");
/** All of them, in the main area. */
export const OverviewView = plugin.view("overview");
/** What gives the overview an address: one in Pi. */
export const OverviewKind = plugin.thing("overview", {
  version: 1,
  ticks: { read: { label: messages.message("tickOverview"), gives: [], atLeast: viewer } },
  input: obj({}),
  seed: { name: "Automations", input: {} },
});

/** Every automation the reader may see, in any session. */
export const AllAutomations = plugin.selection("all", { kinds: [AutomationKind], depth: "everything", sort: [{ by: "name", dir: "asc" }] });

/** Where a new automation's chat can go. */
export const Projects = plugin.selection("projects", { kinds: [Project], depth: "everything", sort: [{ by: "name", dir: "asc" }] });

/** An automation as agents see it. */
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

/** When, in the words an agent writes. */
export const AgentWhen = union([
  obj({ cron: str({ min: 1, max: 200 }), timezone: opt(str({ min: 1, max: 100 })), webhook: opt(lit(true)) }),
  obj({ at: str({ min: 1, max: 40 }) }),
  obj({ webhook: lit(true) }),
]);
export const SetArgs = {
  id: opt(str({ min: 1, max: 100 })),
  name: opt(described(str({ min: 1, max: 100 }), "Needed for a new one: a few words people recognise it by.")),
  task: opt(
    described(Task, "Needed for a new one: what to do in each run, where to look and how to report. Write it for someone who has not read this conversation."),
  ),
  when: opt(
    described(
      AgentWhen,
      'Needed for a new one. {"cron": "0 8 * * *"}: five fields, in this computer\'s time zone unless `timezone` (like "Europe/Amsterdam") says otherwise. ' +
        '{"at": "2027-01-05T09:00:00+01:00"}: once. {"webhook": true}: the answer has the address that starts it with a POST; connect the other service to it yourself if you can. {"cron": "*/10 * * * *", "webhook": true}: both, for watching something: a call only makes the check run now, and the plan finds what calls missed, also after sleep.',
    ),
  ),
  check: opt(
    described(
      Check,
      "A shell command that decides whether there is anything to do, so that no model runs for nothing. Use one whenever a command can tell. It runs in this session's folder for at most 2 minutes. " +
        "Print one line for each thing that is there now and needs work, worded the same each time: you get only the lines that the last time didn't have, and with none the run ends there. A webhook's body is in $AUTOMATION_EVENT. Try it first. Empty removes it.",
    ),
  ),
};
export const ManageArgs = {
  action: oneOf("list", "pause", "resume", "run", "delete"),
  id: opt(described(str({ min: 1, max: 100 }), `From the list or from ${SET_TOOL}. Every action but list needs it.`)),
  data: opt(
    described(
      Data,
      "For run, of one with a webhook: JSON to call it with, like what the other service sends, to try the whole way. The task is done for real.",
    ),
  ),
};
export const ManageAnswer = obj({ automations: arr(AgentAutomation) });

/** What the tools ask of the server. A session's agents only reach the automations of their own session. */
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

/** A run's message to the agent, which people see as one line. */
export const RunNote = obj({ automation: AutomationId, name: str(), from: RunFrom });
export type RunNote = Static<typeof RunNote>;
export const RunEntry = plugin.entry<RunNote>("run");

/** What a run asks of its session. */
export const SessionRuns = plugin.remote("runs", {
  version: 1,
  params: { session: SessionId },
  hostAddress: ({ session }) => Session({ session }),
  admission: obj({}),
  methods: {
    /** Runs a command where the agent works, with the webhook's data in `AUTOMATION_EVENT`. */
    check: method(obj({ command: str(), event: str() }), obj({ code: int(), output: str(), error: str() })),
    /** Gives the agent a task, with `data` in a file when it is given, and waits for its answer. The same `request` again waits for the same answer. */
    work: method(obj({ request: str(), note: RunNote, text: str(), data: opt(str()) }), obj({ answered: bool(), text: str() })),
  },
});
