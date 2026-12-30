// A pipeline as it flows: a column for each stage, a block for each job, and lines from each stage to the next. Below it
// is the log of the job that is picked.
import { ErrorLine, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { StageShown } from "./contract.ts";
import { keepLog, logKept } from "./kept.ts";
import { messages } from "./messages.ts";
import { Mark, More, Out, stateText } from "./parts.tsx";
import styles from "./pipelines.module.css";
import type { Doing } from "./rows.tsx";
import { linesOf } from "./src/log.ts";
import { byState, doneOf, stateOf } from "./src/progress.ts";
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

/** What opens by itself: what failed, or what runs. */
const likely = (jobs: readonly Job[]) => ["failed", "running"].map((state) => jobs.find((job) => job.state === state)).find(Boolean);
const hasRun = ({ jobs }: StageShown) => jobs.some(({ state }) => state !== "waiting" && state !== "skipped");
/** GitLab's own first and last stages are called `.pre` and `.post`. */
const stageName = ({ name }: StageShown) => name.replace(/^\./, "");

export function Pipeline({ stages, now, repo, pipeline, plain }: PipelineProps) {
  const [chosen, setChosen] = useState<string>();
  const { overlap } = useAction();
  const flow = useRef<HTMLOListElement>(null);
  const jobs = stages?.flatMap((stage) => stage.jobs) ?? [];
  const id = chosen ?? likely(jobs)?.id ?? "";
  const picked = jobs.find((job) => job.id === id);
  // A long pipeline scrolls: what is picked is in view.
  useEffect(() => {
    const [box, block] = [flow.current, flow.current?.querySelector<HTMLElement>("[aria-pressed=true]")];
    if (id === "" || !box || !block) return;
    const [outer, inner] = [box.getBoundingClientRect(), block.getBoundingClientRect()];
    if (inner.left < outer.left || inner.right > outer.right) box.scrollLeft += inner.left - outer.left - (outer.width - inner.width) / 2;
  }, [id]);
  if (!stages) return <Skeleton />;
  /** The pointer comes to a job: its log is likely next, before the others that are read in the background. */
  const readAhead = (job: Job) => {
    if (job.state === "running" || job.state === "skipped" || job.state === "waiting" || logKept(repo, job.id) !== undefined) return;
    void overlap(async (ctx) => keepLog(repo, job.id, (await plain.log({ repo, pipeline, job: job.id }, ctx)).log));
  };
  return (
    <>
      <ol className={styles.flow} ref={flow}>
        {stages.map((stage, at) => (
          <Stage
            key={stage.name}
            named={stages.length > 1}
            next={stages[at + 1]}
            previous={stages[at - 1]}
            now={now}
            onPick={(job) => setChosen(job === id ? "" : job)}
            onReadAhead={readAhead}
            picked={id}
            stage={stage}
          />
        ))}
      </ol>
      {picked ? <Log job={picked} key={picked.id} pipeline={pipeline} plain={plain} repo={repo} /> : null}
    </>
  );
}

type StageProps = {
  readonly stage: StageShown;
  readonly previous: StageShown | undefined;
  readonly next: StageShown | undefined;
  readonly named: boolean;
  readonly picked: string;
  readonly now: number;
  readonly onPick: (job: string) => void;
  readonly onReadAhead: (job: Job) => void;
};

function Stage({ stage, previous, next, named, picked, now, onPick, onReadAhead }: StageProps) {
  const { t } = useMessages(messages);
  const [all, setAll] = useState(false);
  const jobs = stage.jobs.toSorted(byState);
  // One more block costs as much as the words that hide it.
  const shown = all || jobs.length <= JOBS_SHOWN + 1 ? jobs : jobs.slice(0, JOBS_SHOWN);
  /** The line to a job is solid when the pipeline came that way. */
  const wayTo = ({ state }: Job) => {
    if (state === "waiting" || state === "skipped" || !previous || !hasRun(previous)) return "ahead";
    return state === "running" ? "now" : "behind";
  };
  const goesOn = next !== undefined && hasRun(stage) && hasRun(next);
  return (
    <li>
      {named ? (
        <span className={styles.stageName} title={stageName(stage)}>
          {/* Its only job can say the same already. */}
          {jobs.length === 1 && jobs[0]?.name === stageName(stage) ? "\u00a0" : stageName(stage)}
        </span>
      ) : null}
      <ul aria-label={`${stageName(stage)}, ${stateText(stateOf(stage.jobs), t)}`}>
        {shown.map((job, row) => {
          const time = timeText(job, now);
          return (
            <li key={job.id}>
              {previous ? <Way kind={wayTo(job)} row={row} /> : null}
              <button
                aria-label={[job.name, stateText(job.state, t), time].filter(Boolean).join(", ")}
                aria-pressed={job.id === picked}
                className={styles.job}
                data-state={job.state}
                onClick={() => onPick(job.id)}
                onPointerEnter={() => onReadAhead(job)}
                title={[job.name, time].filter(Boolean).join(", ")}
                type="button"
              >
                <Mark done={doneOf(job, now)} state={job.state} />
                <span className={styles.jobName}>{job.name}</span>
                {job.state === "running" ? <span className={styles.took}>{time}</span> : null}
              </button>
              {next ? <Way kind={goesOn ? "behind" : "ahead"} out row={row} /> : null}
            </li>
          );
        })}
      </ul>
      {shown.length < jobs.length ? <More onClick={() => setAll(true)}>{t("showMore", jobs.length - shown.length)}</More> : null}
    </li>
  );
}

/** How far a job is below the one before it, and how round a corner is; the styles have the first one too. */
const PITCH = 42;
const CORNER = 10;
const HALF_GAP = 16;

/** Half of the way between two stages: from a job to the line that joins them, or from there to a job. */
function Way({ kind, row, out = false }: { readonly kind: "behind" | "now" | "ahead"; readonly row: number; readonly out?: boolean }) {
  const down = row * PITCH;
  const straight = HALF_GAP - CORNER;
  const path =
    row === 0
      ? `M0 1H${HALF_GAP}`
      : out
        ? `M0 ${down}h${straight}q${CORNER} 0 ${CORNER} ${-CORNER}V0`
        : `M0 0V${down - CORNER}q0 ${CORNER} ${CORNER} ${CORNER}H${HALF_GAP}`;
  return (
    <svg aria-hidden="true" className={styles.way} data-kind={kind} data-out={out || undefined} viewBox={`0 0 ${HALF_GAP} ${Math.max(1, down)}`}>
      <path d={path} />
    </svg>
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
      <span className={styles.toLog}>
        <Out about={t("wholeLog")} href={job.url} />
      </span>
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
