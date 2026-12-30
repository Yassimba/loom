// A pipeline: its stages on one line, and below that the jobs of the one that is picked. The log of a job opens inside it.
import { ErrorLine, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useEffectEvent, useState } from "react";
import type { StageShown } from "./contract.ts";
import { keepLog, logKept } from "./kept.ts";
import { messages } from "./messages.ts";
import { Mark, More, Out, stateText } from "./parts.tsx";
import styles from "./pipelines.module.css";
import type { Doing } from "./rows.tsx";
import { linesOf } from "./src/log.ts";
import { byState, doneOf, shareOf, stateOf } from "./src/progress.ts";
import { durationText } from "./words.ts";

type Job = StageShown["jobs"][number];
const JOBS_SHOWN = 6;
const AGAIN_MS = 10_000;

type PipelineProps = {
  readonly repo: string;
  readonly pipeline: string;
  /** None while they are read. */
  readonly stages: readonly StageShown[] | undefined;
  readonly now: number;
  readonly plain: Doing;
};

/** The stage whose jobs show, and maybe the job whose log does. */
type Picked = { readonly stage: string; readonly job: string };

/** With the log that is likely wanted: of what failed, or of its only job. */
function pick({ name, jobs }: StageShown): Picked {
  const job = jobs.find(({ state }) => state === "failed") ?? (jobs.length === 1 ? jobs[0] : undefined);
  return { stage: name, job: job?.id ?? "" };
}

export function Pipeline({ stages, now, ...where }: PipelineProps) {
  const { t } = useMessages(messages);
  const [chosen, setChosen] = useState<Picked>();
  if (!stages) return <Skeleton />;
  // Until somebody picks one: what failed, or what runs.
  const first = ["failed", "running"].map((state) => stages.find(({ jobs }) => stateOf(jobs) === state)).find(Boolean) ?? stages[0];
  const stage = stages.find(({ name }) => name === chosen?.stage) ?? first;
  if (!stage) return null;
  const job = chosen?.stage === stage.name ? chosen.job : stateOf(stage.jobs) === "failed" ? pick(stage).job : "";
  return (
    <>
      {stages.length === 1 ? null : (
        <ol className={styles.stages}>
          {stages.map((it) => (
            <li key={it.name}>
              <button
                aria-label={`${stageName(it)}, ${stateText(stateOf(it.jobs), t)}`}
                aria-pressed={it === stage}
                className={styles.stage}
                onClick={() => setChosen(pick(it))}
                type="button"
              >
                <Mark done={shareOf(it.jobs, now)} state={stateOf(it.jobs)} />
                {stageName(it)}
              </button>
            </li>
          ))}
        </ol>
      )}
      <Jobs key={stage.name} {...where} job={job} now={now} onOpen={(next) => setChosen({ stage: stage.name, job: next })} stage={stage} />
    </>
  );
}

/** GitLab's own first and last stages are called `.pre` and `.post`. */
const stageName = ({ name }: StageShown) => name.replace(/^\./, "");

type JobsProps = Omit<PipelineProps, "stages"> & { readonly stage: StageShown; readonly job: string; readonly onOpen: (job: string) => void };

function Jobs({ stage, job: opened, now, onOpen, repo, pipeline, plain }: JobsProps) {
  const { t } = useMessages(messages);
  const [all, setAll] = useState(false);
  const { overlap } = useAction();
  /** The pointer comes to a job: its log is likely next, before the others that are read in the background. */
  const readAhead = (job: Job) => {
    if (job.state === "running" || job.state === "skipped" || job.state === "waiting" || logKept(repo, job.id) !== undefined) return;
    void overlap(async (ctx) => keepLog(repo, job.id, (await plain.log({ repo, pipeline, job: job.id }, ctx)).log));
  };
  const jobs = stage.jobs.toSorted(byState);
  // One more line costs as much as the words that hide it.
  const shown = all || jobs.length <= JOBS_SHOWN + 1 ? jobs : jobs.slice(0, JOBS_SHOWN);
  return (
    <div>
      <ul aria-label={stageName(stage)} className={styles.jobs}>
        {shown.map((job) => {
          const open = opened === job.id;
          const time = timeText(job, now);
          return (
            <li data-open={open || undefined} key={job.id}>
              <div className={styles.jobLine}>
                <button
                  aria-expanded={open}
                  aria-label={[job.name, stateText(job.state, t), time].filter(Boolean).join(", ")}
                  className={styles.job}
                  onClick={() => onOpen(open ? "" : job.id)}
                  onPointerEnter={() => readAhead(job)}
                  title={job.name}
                  type="button"
                >
                  <Mark done={doneOf(job, now)} state={job.state} />
                  <span className={styles.jobName}>{job.name}</span>
                  <span className={styles.took}>{time}</span>
                </button>
                {open ? <Out href={job.url}>{t("wholeLog")}</Out> : null}
              </div>
              {open ? <Log job={job} pipeline={pipeline} plain={plain} repo={repo} /> : null}
            </li>
          );
        })}
      </ul>
      {shown.length < jobs.length ? <More onClick={() => setAll(true)}>{t("showMore", jobs.length - shown.length)}</More> : null}
    </div>
  );
}

function timeText({ state, seconds, startedAt }: Job, now: number): string {
  if (state === "running" && startedAt > 0) return durationText(Math.max(0, (now - startedAt) / 1000));
  return state === "skipped" || state === "waiting" || seconds === 0 ? "" : durationText(seconds);
}

type LogProps = { readonly job: Job; readonly repo: string; readonly pipeline: string; readonly plain: Doing };

function Log({ job, repo, pipeline, plain }: LogProps) {
  const { t } = useMessages(messages);
  const { overlap, error } = useAction();
  const [log, setLog] = useState(() => logKept(repo, job.id));
  const ran = job.state !== "skipped" && job.state !== "waiting";
  const going = job.state === "running";
  const load = useEffectEvent(async () => {
    const answer = await overlap((ctx) => plain.log({ repo, pipeline, job: job.id }, ctx));
    if (answer.kind !== "done") return;
    setLog(answer.value.log);
    if (!going) keepLog(repo, job.id, answer.value.log);
  });
  useEffect(() => {
    if (!ran) return;
    if (going || logKept(repo, job.id) === undefined) void load();
    if (!going) return;
    const timer = setInterval(() => void load(), AGAIN_MS);
    return () => clearInterval(timer);
  }, [ran, going, repo, job.id]);
  const lines = linesOf(log ?? "");
  return (
    <section aria-label={job.name} className={styles.log}>
      <ErrorLine text={error} />
      {!ran ? <p>{t(job.state === "waiting" ? "waitingToStart" : "wasSkipped")}</p> : null}
      {ran && log === undefined && !error ? <p className={styles.soon}>{t("readingLog")}</p> : null}
      {ran && log === "" ? <p>{t("noLog")}</p> : null}
      {lines.length === 0 ? null : (
        <pre>
          {lines.map(({ text, bad }, at) => (
            <span data-tone={bad ? "negative" : undefined} key={at}>
              {`${text}\n`}
            </span>
          ))}
        </pre>
      )}
    </section>
  );
}

/** As high as most, so that little moves when it comes. */
function Skeleton() {
  return (
    <div aria-hidden="true" className={styles.skeleton}>
      <span />
      <span />
      <span />
    </div>
  );
}
