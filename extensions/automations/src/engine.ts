import { DatabaseSync } from "node:sqlite";
import { OpenWorkflow } from "openworkflow";
import { BackendSqlite } from "openworkflow/sqlite";
import { cronOf, type When } from "./when.ts";

export type Fire = { readonly automation: string; readonly from: "schedule" | "webhook" | "hand" | "example"; readonly event: string };
export type Outcome = { readonly state: "done" | "quiet" | "failed"; readonly text: string; readonly seen?: string };

/** The steps of a run. After a crash a step can run again for the same `run`, so it must be safe to repeat. */
export type Work = {
  begin(fire: Fire, run: string): Promise<boolean>;
  check(fire: Fire, run: string): Promise<{ news: string | null; seen: string }>;
  agent(fire: Fire, run: string, news: string): Promise<{ answered: boolean; text: string }>;
  end(fire: Fire, run: string, outcome: Outcome): Promise<void>;
};

const CHECK_TRIES = 3;
const AGENT_TRIES = 30;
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
    /** Waits for running steps, so first end whatever they wait for. */
    async stop() {
      await worker.stop();
      await backend.stop();
    },
    async plan(automation: string, when: Exclude<When, { kind: "webhook" }>): Promise<number> {
      const { nextRunAt } = await flow.schedule({ automation, from: "schedule", event: "" }, { id: automation, ...cronOf(when) });
      return nextRunAt?.getTime() ?? 0;
    },
    unplan: (automation: string) => ow.schedules.delete(automation),
    next: async (automation: string) => (await ow.schedules.get(automation))?.nextRunAt?.getTime() ?? 0,
    /** Starts a run now, unless the same `delivery` came in the last day: then the service sent the call twice. */
    async fire(fire: Fire, delivery?: string) {
      await flow.run(fire, delivery === undefined ? {} : { idempotencyKey: `${fire.automation}:${delivery}` });
    },
    data: async (run: string) => ((await backend.getWorkflowRun({ workflowRunId: run }))?.input as Fire | undefined)?.event ?? "",
    retry: async (run: string) => void (await ow.rerunWorkflowRun(run)),
  };
}
export type Engine = ReturnType<typeof openEngine>;

/** Deletes old runs and their webhook data, because OpenWorkflow never does. */
function tidy(path: string): void {
  const db = new DatabaseSync(path);
  db.prepare("DELETE FROM workflow_runs WHERE finished_at < ?").run(new Date(Date.now() - KEPT_DAYS * 86_400_000).toISOString());
  db.close();
}

/** Whether a step has no tries left. Until then, pass the error on, or the engine won't try again. */
function usedUp(error: unknown): boolean {
  const { name, stepFailedAttempts, retryPolicy } = error as { name?: string; stepFailedAttempts?: number; retryPolicy?: { maximumAttempts: number } };
  return name === "StepError" && stepFailedAttempts !== undefined && retryPolicy !== undefined && stepFailedAttempts >= retryPolicy.maximumAttempts;
}
