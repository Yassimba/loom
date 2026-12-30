import { Button, ButtonLink } from "@earendil-works/elanor-react";
import type { Context } from "@earendil-works/pi-roam/v1";
import {
  CallSplitIcon,
  CheckIcon,
  CloseIcon,
  ConfirmPopover,
  EditIcon,
  ErrorLine,
  ForumIcon,
  type PlainAccess,
  RefreshIcon,
  useAction,
  useLinks,
  useMessages,
  VisibilityIcon,
} from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useEffect, useEffectEvent, useRef, useState } from "react";
import type { Change, Pipelines, Repo, Running } from "./contract.ts";
import { pipelineKept, readLogs, readPipeline } from "./kept.ts";
import { messages } from "./messages.ts";
import { Mark, Out } from "./parts.tsx";
import { Pipeline } from "./pipeline.tsx";
import styles from "./pipelines.module.css";
import { type Need, needOf } from "./src/need.ts";
import { doing, secondsLeft, shareDone } from "./src/progress.ts";
import { agoText, authorText, newsText, numberText, reasonText, shortTitle } from "./words.ts";

export type Doing = PlainAccess<typeof Pipelines>;
export type RowProps = {
  readonly now: number;
  readonly nameOf: (repo: string) => string;
  readonly plain: Doing;
  readonly opened: string;
  readonly onOpen: (id: string) => void;
  /** Inside its project: that need not be said again. */
  readonly inProject?: boolean;
};

const ICONS: Record<Need["reason"], [ReactNode, string]> = {
  failed: [<CloseIcon key="i" />, "negative"],
  conflict: [<CallSplitIcon key="i" />, "warning"],
  rebaseNeeded: [<CallSplitIcon key="i" />, "warning"],
  threads: [<ForumIcon key="i" />, "warning"],
  ready: [<CheckIcon key="i" />, "positive"],
  approval: [<Mark done={0} key="i" state="waiting" />, "quiet"],
  checking: [<Mark done={0} key="i" state="waiting" />, "quiet"],
  blocked: [<Mark done={0} key="i" state="waiting" />, "quiet"],
  authorConflict: [<Mark done={0} key="i" state="waiting" />, "quiet"],
  draft: [<EditIcon key="i" />, "quiet"],
  asksReview: [<VisibilityIcon key="i" />, "quiet"],
};

/** Passing over a line is not yet resting on it. */
const REST_MS = 60;

type LineProps = {
  readonly id: string;
  readonly repo: string;
  /** To read ahead; empty when it is there already. */
  readonly pipeline: string;
  readonly icon: ReactNode;
  readonly tone: string;
  readonly title: string;
  /** What is wrong, or what it waits for: what the button doesn't say. */
  readonly news: string;
  /** All of that, for who can't see the icon and the button, and under the pointer. */
  readonly why: string;
  /** Whose it is, and how long ago or how long still. */
  readonly more: readonly string[];
  readonly end: ReactNode;
  readonly row: RowProps;
  readonly error?: string | undefined;
  readonly children: ReactNode;
};

/** Reads a pipeline when somebody is about to open it: the pointer rests on it, or the focus comes to it. */
function useAhead(plain: Doing, repo: string, pipeline: string) {
  const { overlap } = useAction();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const read = () => {
    if (pipeline !== "" && !pipelineKept(repo, pipeline)) void overlap((ctx) => readPipeline(plain, repo, pipeline, ctx));
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  return {
    onFocus: read,
    onPointerEnter: () => {
      clearTimeout(timer.current);
      timer.current = setTimeout(read, REST_MS);
    },
    onPointerLeave: () => clearTimeout(timer.current),
  };
}

/** One thing: its title, and below that where it is and how it stands. Open, the rest is in the same panel. */
function Line({ id, repo, pipeline, icon, tone, title, news, why, more, end, row, error, children }: LineProps) {
  // The same change can be in its project too: only the one that was pressed opens.
  const key = row.inProject ? `${id} in project` : id;
  const open = row.opened === key;
  const ahead = useAhead(row.plain, repo, pipeline);
  return (
    <li className={styles.item} data-open={open || undefined}>
      <div className={styles.row} {...ahead}>
        <span aria-hidden="true" className={styles.icon} data-tone={tone}>
          {icon}
        </span>
        <button aria-expanded={open} className={styles.open} onClick={() => row.onOpen(key)} title={`${title}\n${why}`} type="button">
          <span className={styles.title}>{title}</span>
          <span className={styles.hidden}>. {why}</span>
        </button>
        <span className={styles.about}>
          {row.inProject ? null : <span>{row.nameOf(repo)}</span>}
          {news === "" ? null : (
            <span aria-hidden="true" data-tone={tone}>
              {news}
            </span>
          )}
          {more.map((it) => (it === "" ? null : <span key={it}>{it}</span>))}
        </span>
        <span className={styles.end}>{end}</span>
      </div>
      <ErrorLine text={error} />
      {open ? <div className={styles.detail}>{children}</div> : null}
    </li>
  );
}

export function ChangeRow({ change, ...row }: RowProps & { readonly change: Change }) {
  const { t } = useMessages(messages);
  const need = needOf(change);
  const [icon, tone] = ICONS[need.reason];
  const act = useActs(row.plain);
  const number = numberText(change.repo, change.number);
  const end = (() => {
    switch (need.act) {
      case "fix":
        return <AskPi act={act} change={change.id} pipeline={change.pipeline} repo={change.repo} />;
      case "solve":
        return <AskPi about="conflict" act={act} change={change.id} pipeline={change.pipeline} repo={change.repo} />;
      case "rebase":
        return (
          <Button
            density="compact"
            hierarchy="tertiary"
            semantic="neutral"
            onClick={() => act.run((ctx) => row.plain.rebase({ change: change.id }, ctx))}
            pending={act.pending}
          >
            {t("rebase")}
          </Button>
        );
      case "merge":
        return (
          <ConfirmPopover
            act={t("merge")}
            onConfirm={async (ctx) => void (await row.plain.merge({ change: change.id }, ctx))}
            text={t("mergeText")}
            title={t("mergeTitle", number, change.target)}
            trigger={
              <Button density="compact" hierarchy="tertiary" semantic="neutral">
                {t("merge")}
              </Button>
            }
          />
        );
      case "threads":
      case "review":
        return (
          <ButtonLink density="compact" hierarchy="tertiary" semantic="neutral" href={change.url} rel="noreferrer" target="_blank">
            {t(need.act === "review" ? "review" : "seeThreads")}
          </ButtonLink>
        );
      default:
        return null;
    }
  })();
  return (
    <Line
      end={end}
      error={act.error}
      icon={icon}
      id={change.id}
      pipeline={change.pipeline}
      repo={change.repo}
      row={row}
      title={shortTitle(change.title)}
      tone={tone}
      news={newsText(need, change, t)}
      more={[authorText(change), agoText(change.updatedAt, row.now)]}
      why={reasonText(need, change, t)}
    >
      <Detail
        act={act}
        pipeline={change.pipeline}
        repo={change.repo}
        row={row}
        link={{ href: change.url, text: number }}
        branches={[change.branch, change.target]}
      />
    </Line>
  );
}

/** A main branch that fails. */
export function BrokenRow({ repo, ...row }: RowProps & { readonly repo: Repo }) {
  const { t } = useMessages(messages);
  const act = useActs(row.plain);
  const why = repo.mainJob === "" ? t("failed") : t("jobFailed", repo.mainJob);
  return (
    <Line
      end={<AskPi act={act} change="" pipeline={repo.mainPipeline} repo={repo.id} />}
      error={act.error}
      icon={<CloseIcon />}
      id={`${repo.id} main`}
      pipeline={repo.mainPipeline}
      repo={repo.id}
      row={row}
      title={repo.main}
      tone="negative"
      news={why}
      why={why}
      more={[agoText(repo.mainAt, row.now)]}
    >
      <Detail act={act} pipeline={repo.mainPipeline} repo={repo.id} row={row} />
    </Line>
  );
}

type Acts = ReturnType<typeof useActs>;
/** What a row can do. Pi's own chat opens when it has started. */
function useActs(plain: Doing) {
  const action = useAction();
  const links = useLinks();
  return {
    pending: action.pending,
    error: action.error,
    run: (call: (ctx: Context) => Promise<unknown>) => void action.run(call),
    askPi: (args: Parameters<Doing["askPi"]>[0]) =>
      void action.run(async (ctx) => {
        const { session } = await plain.askPi(args, ctx);
        links.open({ kind: "workspace", workspace: session });
      }),
  };
}

type AskPiProps = {
  readonly act: Acts;
  readonly repo: string;
  readonly change: string;
  readonly pipeline: string;
  readonly about?: "failure" | "conflict";
};
function AskPi({ act, repo, change, pipeline, about = "failure" }: AskPiProps) {
  const { t } = useMessages(messages);
  return (
    <Button
      aria-label={t("askPi")}
      density="compact"
      hierarchy="tertiary"
      semantic="neutral"
      onClick={() => act.askPi({ repo, change, pipeline, about })}
      pending={act.pending}
      title={t("askPi")}
    >
      {t("fix")}
    </Button>
  );
}

type FactsProps = {
  readonly branches?: readonly [from: string, to: string] | undefined;
  readonly link?: { readonly href: string; readonly text: string } | undefined;
  /** Of the pipeline; none while it is read. */
  readonly url?: string | undefined;
  readonly children?: ReactNode;
};

/** Where a change goes, and the ways to it. */
function Facts({ branches, link, url, children }: FactsProps) {
  const { t } = useMessages(messages);
  return (
    <div className={styles.facts}>
      {branches ? (
        <span className={styles.branches} title={branches.join(" → ")}>
          <span>{branches[0]}</span>
          <span>→ {branches[1]}</span>
        </span>
      ) : null}
      <span className={styles.acts}>
        {children}
        {url ? <Out href={url}>{t("pipeline")}</Out> : null}
        {link ? <Out href={link.href}>{link.text}</Out> : null}
      </span>
    </div>
  );
}

type DetailProps = Pick<FactsProps, "branches" | "link"> & {
  readonly act: Acts;
  readonly row: RowProps;
  readonly repo: string;
  readonly pipeline: string;
};

/** Where it stands and where it goes; its pipeline below. */
function Detail({ act, row, repo, pipeline, link, branches }: DetailProps) {
  const { t } = useMessages(messages);
  const { overlap, error } = useAction();
  // What was read before shows at once, and is replaced when it changed.
  const [read, setRead] = useState(() => pipelineKept(repo, pipeline));
  const ahead = useAction();
  const load = useEffectEvent(async () => {
    const answer = await overlap((ctx) => readPipeline(row.plain, repo, pipeline, ctx));
    if (answer.kind !== "done") return;
    setRead(answer.value);
    void ahead.overlap((ctx) => readLogs(row.plain, repo, pipeline, ctx));
  });
  useEffect(() => {
    if (pipeline !== "") void load();
  }, [pipeline]);
  const failed = read?.stages.some(({ jobs }) => jobs.some(({ state }) => state === "failed"));
  return (
    <>
      <Facts branches={branches} link={link} url={read?.url}>
        {failed ? (
          <button className={styles.quietLink} disabled={act.pending} onClick={() => act.run((ctx) => row.plain.rerun({ repo, pipeline }, ctx))} type="button">
            <RefreshIcon />
            {t("runAgain")}
          </button>
        ) : null}
      </Facts>
      <ErrorLine text={error} />
      {pipeline === "" ? (
        <p className={styles.quiet}>{t("noPipeline")}</p>
      ) : error ? null : (
        <Pipeline now={row.now} pipeline={pipeline} plain={row.plain} repo={repo} stages={read?.stages} />
      )}
    </>
  );
}

/** The time now, right to a second. */
function useSeconds(): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

export function RunningRow({ running, change, ...row }: RowProps & { readonly running: Running; readonly change: Change | undefined }) {
  const { t } = useMessages(messages);
  const now = useSeconds();
  const left = secondsLeft(running, now);
  const jobs = running.stages.flatMap(({ jobs }) => jobs);
  const failed = jobs.find(({ state }) => state === "failed");
  const time =
    left === undefined
      ? t("jobsDone", jobs.filter(({ state }) => state !== "running" && state !== "waiting").length, jobs.length)
      : left < 1
        ? t("almost")
        : left > 60
          ? t("minutesLeft", Math.ceil(left / 60))
          : t("secondsLeft", Math.ceil(left));
  const news = failed ? t("jobFailed", failed.name) : "";
  return (
    <Line
      end={
        <span aria-hidden="true" className={styles.track}>
          <span style={{ inlineSize: `${shareDone(running, now) * 100}%` }} />
        </span>
      }
      icon={failed ? <CloseIcon /> : <span className={styles.pulse} />}
      id={`${running.repo} ${running.pipeline}`}
      more={[time]}
      news={news}
      pipeline=""
      repo={running.repo}
      row={row}
      title={shortTitle(running.title)}
      tone={failed ? "negative" : "information"}
      why={news || doing(running).join(", ") || t("waitingToStart")}
    >
      <Facts
        branches={change && [change.branch, change.target]}
        link={change && { href: change.url, text: numberText(change.repo, change.number) }}
        url={running.url}
      />
      <Pipeline now={now} pipeline={running.pipeline} plain={row.plain} repo={running.repo} stages={running.stages} />
    </Line>
  );
}
