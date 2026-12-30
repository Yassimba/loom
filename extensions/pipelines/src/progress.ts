import type { Running, RunState, StageShown } from "../contract.ts";

const ended = (state: string) => state !== "running" && state !== "waiting";

export function lengthOf({ jobs }: StageShown): number {
  return Math.max(0, ...jobs.map((job) => (ended(job.state) && job.seconds > 0 ? job.seconds : job.usual)));
}

export function doneOf({ state, startedAt, usual }: StageShown["jobs"][number], now: number): number {
  if (ended(state)) return 1;
  if (state === "waiting" || startedAt === 0) return 0;
  return usual > 0 ? Math.min(0.95, Math.max(0.03, (now - startedAt) / 1000 / usual)) : 0.5;
}

export function secondsLeft({ stages }: Running, now: number): number | undefined {
  const jobs = stages.flatMap((stage) => stage.jobs).filter(({ state }) => !ended(state));
  if (!jobs.some(({ usual }) => usual > 0)) return undefined;
  const left = stages.map((stage) =>
    Math.max(
      0,
      ...stage.jobs
        .filter(({ state }) => !ended(state))
        .map(({ state, startedAt, usual }) => Math.max(0, usual - (state === "running" && startedAt > 0 ? (now - startedAt) / 1000 : 0))),
    ),
  );
  return left.reduce((sum, seconds) => sum + seconds, 0);
}

export function shareDone(running: Running, now: number): number {
  const left = secondsLeft(running, now);
  const jobs = running.stages.flatMap(({ jobs }) => jobs);
  if (left === undefined) return jobs.filter(({ state }) => ended(state)).length / Math.max(1, jobs.length);
  const total = running.stages.reduce((sum, stage) => sum + lengthOf(stage), 0);
  return total > 0 ? Math.min(0.97, Math.max(0.03, 1 - left / total)) : 0.5;
}

export function doing({ stages }: Running): string[] {
  const busy = stages.filter(({ jobs }) => jobs.some(({ state }) => state === "running"));
  return busy.flatMap(({ jobs }) => jobs.filter(({ state }) => state === "running").map(({ name }) => name));
}

type Job = StageShown["jobs"][number];
const ORDER = ["failed", "running", "allowed", "waiting", "passed", "skipped"];
export const byState = (a: Job, b: Job) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state);

export function stateOf(jobs: readonly Job[]): RunState {
  const has = (state: RunState) => jobs.some((job) => job.state === state);
  if (has("failed")) return "failed";
  if (has("running")) return "running";
  if (has("waiting")) return has("passed") || has("allowed") ? "running" : "waiting";
  return has("passed") || has("allowed") ? "passed" : "skipped";
}
