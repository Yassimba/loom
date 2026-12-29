// Runs automations on OpenWorkflow: each run is a workflow whose finished steps are saved in SQLite, so a restart goes
// on where it stopped. Knows nothing of Pi Roam: what the steps do comes in as `Work`.
import { DatabaseSync } from "node:sqlite";
import { OpenWorkflow } from "openworkflow";
import { BackendSqlite } from "openworkflow/sqlite";
import { cronOf, type When } from "./when.ts";

/** What starts a run: the automation, by whom, and a webhook's data. */
export type Fire = { readonly automation: string; readonly from: "schedule" | "webhook" | "hand" | "example"; readonly event: string };
export type Outcome = { readonly state: "done" | "quiet" | "failed"; readonly text: string; readonly seen?: string };

/** The steps of a run. Each may be called again for the same `run` after a crash, and must then do no harm. */
export type Work = {
  /** Whether the run goes on: not when its automation is gone, paused or still at an earlier run. */
  begin(fire: Fire, run: string): Promise<boolean>;
  /** What is new, or `null` when nothing is; and all it found, for the next time. An automation without a check answers "" for both. */
  check(fire: Fire, run: string): Promise<{ news: string | null; seen: string }>;
  /** Has the agent do the task; its answer. */
  agent(fire: Fire, run: string, news: string): Promise<{ answered: boolean; text: string }>;
  end(fire: Fire, run: string, outcome: Outcome): Promise<void>;
};

const CHECK_TRIES = 3;
/** Restarts and a machine that is away use up tries too: with at most 100 s between them, this is about 45 minutes. */
const AGENT_TRIES = 30;
/** Runs at once, each waiting for its agent. */
const AT_ONCE = 20;

const KEPT_DAYS = 30;

export function openEngine(path: string, work: Work, report: (what: string, error: unknown) => void) {
  const backend = BackendSqlite.connect(path);
  tidy(path);
  const quiet = () => {};
  const ow = new OpenWorkflow({ backend, logger: { debug: quiet, info: quiet, warn: quiet, error: (what, error) => report(what, error) } });
  const flow = ow.defineWorkflow<Fire, null>({ name: "automation" }, async ({ input: fire, step, run: { id } }) => {
    const end = (outcome: Outcome) => step.run({ name: "end" }, () => work.end(fire, id, outcome));
    if (!(await step.run({ name: "begin" }, () => work.begin(fire, id)))) return null;
    try {
      const { news, seen } = await step.run({ name: "check", retryPolicy: { maximumAttempts: CHECK_TRIES } }, () => work.check(fire, id));
      if (news === null) {
        await end({ state: "quiet", text: "", ...(seen === "" ? {} : { seen }) });
        return null;
      }
      const { answered, text } = await step.run({ name: "agent", retryPolicy: { maximumAttempts: AGENT_TRIES } }, () => work.agent(fire, id, news));
      // Kept only once the agent had it: a run that failed finds the same news again next time.
      await end(answered ? { state: "done", text, ...(seen === "" ? {} : { seen }) } : { state: "failed", text });
    } catch (error) {
      if (!usedUp(error)) throw error;
      await end({ state: "failed", text: (error as Error).message });
    }
    return null;
  });
  const worker = ow.newWorker({ concurrency: AT_ONCE });
  return {
    start: () => worker.start(),
    /** Waits for the steps under way: end what they wait for first. */
    async stop() {
      await worker.stop();
      await backend.stop();
    },
    /** Plans `automation` by the clock; the same plan again changes nothing. Its next run. Throws on a bad plan. */
    async plan(automation: string, when: Exclude<When, { kind: "webhook" }>): Promise<number> {
      const { nextRunAt } = await flow.schedule({ automation, from: "schedule", event: "" }, { id: automation, ...cronOf(when) });
      return nextRunAt?.getTime() ?? 0;
    },
    unplan: (automation: string) => ow.schedules.delete(automation),
    next: async (automation: string) => (await ow.schedules.get(automation))?.nextRunAt?.getTime() ?? 0,
    /** Starts a run now. A `delivery` seen in the last day starts none: it is the same call sent again. */
    async fire(fire: Fire, delivery?: string) {
      await flow.run(fire, delivery === undefined ? {} : { idempotencyKey: `${fire.automation}:${delivery}` });
    },
    /** What the webhook of `run` was called with; empty when none was, or when it is no longer kept. */
    data: async (run: string) => ((await backend.getWorkflowRun({ workflowRunId: run }))?.input as Fire | undefined)?.event ?? "",
    retry: async (run: string) => void (await ow.rerunWorkflowRun(run)),
  };
}
export type Engine = ReturnType<typeof openEngine>;

/** Drops runs that ended long ago, with their webhook data. OpenWorkflow keeps everything and has no call for this. */
function tidy(path: string): void {
  const db = new DatabaseSync(path);
  db.prepare("DELETE FROM workflow_runs WHERE finished_at < ?").run(new Date(Date.now() - KEPT_DAYS * 86_400_000).toISOString());
  db.close();
}

/** Whether a step failed for the last time. Before that, the engine must see the error, or it won't try again. */
function usedUp(error: unknown): boolean {
  const { name, stepFailedAttempts, retryPolicy } = error as { name?: string; stepFailedAttempts?: number; retryPolicy?: { maximumAttempts: number } };
  return name === "StepError" && stepFailedAttempts !== undefined && retryPolicy !== undefined && stepFailedAttempts >= retryPolicy.maximumAttempts;
}
