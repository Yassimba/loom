// What the page read before, so that opening it again shows it in the same moment.
import type { Doing } from "./rows.tsx";

export type PipelineRead = Awaited<ReturnType<Doing["pipeline"]>>;

/** Keeps the newest `size`. */
function kept<T>(size: number) {
  const known = new Map<string, T>();
  return {
    get: (key: string) => known.get(key),
    set: (key: string, value: T) => {
      known.delete(key);
      known.set(key, value);
      if (known.size > size) known.delete(known.keys().next().value as string);
    },
  };
}

const pipelines = kept<PipelineRead>(100);
/** Of jobs that ended: these never change. */
const logs = kept<string>(1000);

const pipelineKey = (repo: string, pipeline: string) => `${repo} ${pipeline}`;
const keepLogs = (repo: string, some: readonly { readonly job: string; readonly log: string }[]) => {
  for (const { job, log } of some) logs.set(`${repo} ${job}`, log);
};

export const pipelineKept = (repo: string, pipeline: string) => pipelines.get(pipelineKey(repo, pipeline));
export const logKept = (repo: string, job: string) => logs.get(`${repo} ${job}`);
export const keepLog = (repo: string, job: string, log: string) => logs.set(`${repo} ${job}`, log);

export async function readPipeline(plain: Doing, repo: string, pipeline: string, ctx: Parameters<Doing["pipeline"]>[1]): Promise<PipelineRead> {
  const read = await plain.pipeline({ repo, pipeline }, ctx);
  pipelines.set(pipelineKey(repo, pipeline), read);
  keepLogs(repo, read.logs);
  return read;
}

/** The logs of all its jobs, for the next press. */
export async function readLogs(plain: Doing, repo: string, pipeline: string, ctx: Parameters<Doing["logs"]>[1]): Promise<void> {
  keepLogs(repo, (await plain.logs({ repo, pipeline }, ctx)).logs);
}
