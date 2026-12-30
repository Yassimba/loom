// How far a pipeline is, from how long its jobs took last time.
import type { Running, RunState, StageShown } from "../contract.ts";

const ended = (state: string) => state !== "running" && state !== "waiting";

/** Seconds a stage usually takes: as long as its longest job. */
export function lengthOf({ jobs }: StageShown): number {
  return Math.max(0, ...jobs.map((job) => (ended(job.state) && job.seconds > 0 ? job.seconds : job.usual)));
}

/** How far a job is, 0 to 1. One that takes longer than usual stops just before the end. */
export function doneOf({ state, startedAt, usual }: StageShown["jobs"][number], now: number): number {
  if (ended(state)) return 1;
  if (state === "waiting" || startedAt === 0) return 0;
  return usual > 0 ? Math.min(0.95, Math.max(0.03, (now - startedAt) / 1000 / usual)) : 0.5;
}

/** Seconds left; none when it is not known, 0 when it takes longer than usual. */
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

/** How far all of it is, 0 to 1. */
export function shareDone(running: Running, now: number): number {
  const left = secondsLeft(running, now);
  const jobs = running.stages.flatMap(({ jobs }) => jobs);
  if (left === undefined) return jobs.filter(({ state }) => ended(state)).length / Math.max(1, jobs.length);
  const total = running.stages.reduce((sum, stage) => sum + lengthOf(stage), 0);
  return total > 0 ? Math.min(0.97, Math.max(0.03, 1 - left / total)) : 0.5;
}

/** What runs now: a stage of more, else its jobs. */
export function doing({ stages }: Running): string[] {
  const busy = stages.filter(({ jobs }) => jobs.some(({ state }) => state === "running"));
  return busy.flatMap(({ jobs }) => jobs.filter(({ state }) => state === "running").map(({ name }) => name));
}

type Job = StageShown["jobs"][number];
const ORDER = ["failed", "running", "allowed", "waiting", "passed", "skipped"];
/** What needs a look first. */
export const byState = (a: Job, b: Job) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state);

/** How a stage stands: as its job that matters most. */
export function stateOf(jobs: readonly Job[]): RunState {
  const has = (state: RunState) => jobs.some((job) => job.state === state);
  if (has("failed")) return "failed";
  if (has("running")) return "running";
  // Some are done and others wait: it is on its way.
  if (has("waiting")) return has("passed") || has("allowed") ? "running" : "waiting";
  return has("passed") || has("allowed") ? "passed" : "skipped";
}

/** How much of a stage is behind it, 0 to 1. */
export function shareOf(jobs: readonly Job[], now: number): number {
  const weight = ({ seconds, usual }: Job) => Math.max(1, seconds || usual);
  const total = jobs.reduce((sum, job) => sum + weight(job), 0);
  return jobs.reduce((sum, job) => sum + weight(job) * doneOf(job, now), 0) / Math.max(1, total);
}
