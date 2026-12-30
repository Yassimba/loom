// A line for each project and a cell for each day: what came of its pipelines.
import { Button } from "@earendil-works/elanor-react";
import { ConfirmPopover, ErrorLine, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type KeyboardEvent, type MouseEvent, memo, useEffect, useEffectEvent, useMemo, useState } from "react";
import type { Change, Day, Repo } from "./contract.ts";
import { messages } from "./messages.ts";
import { Mark, More, stateText } from "./parts.tsx";
import styles from "./pipelines.module.css";
import { ChangeRow, type Doing, type RowProps } from "./rows.tsx";
import { byLife, needOf } from "./src/need.ts";
import { clockText, dayText, type T } from "./words.ts";

const DAYS = 28;
const FIRST_SHOWN = 24;
const CHANGES_SHOWN = 6;

/** The project that is open, and the day whose runs show. */
export type Shown = { readonly repo: string; readonly day: string | undefined } | undefined;

function daysUntil(now: number): string[] {
  return Array.from({ length: DAYS }, (_, at) => {
    const date = new Date(now);
    date.setDate(date.getDate() - (DAYS - 1 - at));
    return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((part) => String(part).padStart(2, "0")).join("-");
  });
}

type HeatMapProps = {
  readonly repos: readonly Repo[];
  readonly changes: readonly Change[];
  /** The ids of the projects where something runs, in one text. */
  readonly running: string;
  readonly names: ReadonlyMap<string, string>;
  readonly shown: Shown;
  readonly onShow: (shown: Shown) => void;
  readonly all: boolean;
  readonly searching: boolean;
  readonly onMore: (part: string) => void;
  readonly row: RowProps;
};

const NONE: readonly Change[] = [];

export const HeatMap = memo(function HeatMap({ repos, changes, running, names, shown, onShow, all, searching, onMore, row }: HeatMapProps) {
  const { t } = useMessages(messages);
  const [tip, setTip] = useState<{ text: string; x: number; y: number }>();
  const today = new Date(row.now).toDateString();
  const days = useMemo(() => daysUntil(new Date(today).getTime()), [today]);
  const byRepo = useMemo(() => Map.groupBy(changes, ({ repo }) => repo), [changes]);
  const live = useMemo(() => repos.toSorted(byLife(new Set(running.split(" ")))), [repos, running]);
  const busy = new Set(running.split(" "));
  const lines = live.slice(0, all || searching ? undefined : FIRST_SHOWN);
  /** The day under the pointer. One listener for thousands of cells, and their words are only made when asked for. */
  const cellAt = (event: MouseEvent) => {
    const cell = event.target instanceof HTMLElement ? event.target.closest<HTMLElement>("[data-day]") : null;
    const id = cell?.closest<HTMLElement>("[data-project]")?.dataset.project;
    const repo = id && repos.find((it) => it.id === id);
    return cell && repo ? { cell, repo, day: cell.dataset.day ?? "" } : undefined;
  };
  const point = (event: MouseEvent) => {
    const at = cellAt(event);
    if (!at) return setTip(undefined);
    const { left, width, top } = at.cell.getBoundingClientRect();
    setTip({ text: dayWords(at.repo, at.day, row.now, t), x: left + width / 2, y: top });
  };
  const pick = (event: MouseEvent) => {
    const at = cellAt(event);
    if (!at?.repo.days.some(({ day }) => day === at.day)) return;
    onShow(shown?.repo === at.repo.id && shown.day === at.day ? undefined : { repo: at.repo.id, day: at.day });
  };
  return (
    <section className={styles.projects}>
      <h2 className={styles.heading}>{t("projects")}</h2>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: the arrow keys do on a project's name what a press on its cells does. */}
      {/* biome-ignore lint/a11y/useKeyWithMouseEvents: as above. */}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: as above. */}
      <div onClick={pick} onMouseLeave={() => setTip(undefined)} onMouseOver={point}>
        {lines.length === 0 ? null : (
          <div aria-hidden="true" className={`${styles.line} ${styles.dates}`}>
            <span className={styles.days}>
              {days.map((day, at) => (
                <span className={styles.date} data-back={DAYS - 1 - at} key={day}>
                  {at === DAYS - 1 ? t("today") : new Date(`${day}T12:00:00`).getDay() === 1 && at < DAYS - 3 ? dateText(day) : ""}
                </span>
              ))}
            </span>
          </div>
        )}
        <ul className={styles.list}>
          {lines.map((repo) => {
            const open = shown?.repo === repo.id;
            return (
              <Project
                changes={byRepo.get(repo.id) ?? NONE}
                day={open ? shown.day : undefined}
                days={days}
                key={repo.id}
                name={names.get(repo.id) ?? repo.name}
                onShow={onShow}
                repo={repo}
                row={open ? row : undefined}
                running={busy.has(repo.id)}
              />
            );
          })}
        </ul>
      </div>
      {live.length > FIRST_SHOWN && !searching ? (
        <More onClick={() => onMore("projects")}>{all ? t("showLess") : t("showMore", live.length - lines.length)}</More>
      ) : null}
      {tip === undefined ? null : (
        <span className={styles.tip} style={{ insetInlineStart: tip.x, insetBlockStart: tip.y }}>
          {tip.text}
        </span>
      )}
    </section>
  );
});

function dayWords(repo: Repo, day: string, now: number, t: T): string {
  const known = repo.days.find((it) => it.day === day);
  return t("dayRuns", dayText(day, now, t), known?.runs ?? 0, known?.failed ?? 0);
}

const dateText = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short" });

/** What passed stays pale, so that what failed stands out: a little, or most of it. */
const lookOf = ({ passed, failed }: Day) => (passed + failed === 0 ? "none" : failed === 0 ? "passed" : failed < passed ? "some" : "most");

type ProjectProps = {
  readonly repo: Repo;
  readonly name: string;
  readonly days: readonly string[];
  readonly changes: readonly Change[];
  readonly running: boolean;
  readonly day: string | undefined;
  readonly onShow: (shown: Shown) => void;
  /** Only for the open one: it changes with the time. */
  readonly row: RowProps | undefined;
};

const Project = memo(function Project({ repo, name, days, changes, running, day, onShow, row }: ProjectProps) {
  const { t } = useMessages(messages);
  const open = row !== undefined;
  const byDay = new Map(repo.days.map((it) => [it.day, it]));
  const bots = changes.filter(({ bot }) => bot);
  const people = changes.filter(({ bot }) => !bot);
  const sum = (part: "runs" | "failed") => repo.days.reduce((total, it) => total + it[part], 0);
  const onKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      const all = [...document.querySelectorAll<HTMLElement>(`.${styles.project}`)];
      all[all.indexOf(event.currentTarget) + (event.key === "ArrowDown" ? 1 : -1)]?.focus();
    } else if ((event.key === "ArrowLeft" || event.key === "ArrowRight") && repo.days.length > 0) {
      const at = repo.days.findIndex((it) => it.day === day);
      const next = at < 0 ? repo.days.length - 1 : Math.min(repo.days.length - 1, Math.max(0, at + (event.key === "ArrowLeft" ? -1 : 1)));
      onShow({ repo: repo.id, day: repo.days[next]?.day });
    } else return;
    event.preventDefault();
  };
  return (
    <li className={styles.item} data-open={open || undefined}>
      <div className={styles.line} data-project={repo.id}>
        <span className={styles.who}>
          <button
            aria-expanded={open}
            className={styles.project}
            onClick={() => onShow(open ? undefined : { repo: repo.id, day: undefined })}
            onKeyDown={onKey}
            title={repo.id}
            type="button"
          >
            {name}
            <span className={styles.hidden}>. {t("history", sum("runs"), sum("failed"))}</span>
          </button>
          {repo.mainState === "failed" ? <span data-tone="negative">{t("isBroken", repo.main)}</span> : null}
          {people.length === 0 ? null : <span data-tone="quiet">{t("openCount", people.length)}</span>}
        </span>
        <span aria-hidden="true" className={styles.days}>
          {days.map((it, at) => {
            const known = byDay.get(it);
            const back = DAYS - 1 - at;
            return (
              <span
                className={styles.cell}
                data-back={back}
                data-busy={(back === 0 && running) || undefined}
                data-day={it}
                data-picked={day === it || undefined}
                key={it}
                data-came={known && lookOf(known)}
              />
            );
          })}
        </span>
      </div>
      {row === undefined ? null : (
        <div className={styles.inside}>
          {day === undefined ? null : <DayRuns day={day} plain={row.plain} repo={repo.id} title={dayWords(repo, day, row.now, t)} />}
          <Changes {...row} bots={bots} people={people} repo={repo.id} />
        </div>
      )}
    </li>
  );
});

type Runs = Awaited<ReturnType<Doing["day"]>>["runs"];
const RUNS_SHOWN = 16;

function DayRuns({ repo, day, title, plain }: { readonly repo: string; readonly day: string; readonly title: string; readonly plain: Doing }) {
  const { t } = useMessages(messages);
  const { overlap, error } = useAction();
  const [read, setRead] = useState<{ day: string; runs: Runs }>();
  const load = useEffectEvent(async (asked: string) => {
    const answer = await overlap((ctx) => plain.day({ repo, day: asked }, ctx));
    if (answer.kind === "done") setRead({ day: asked, runs: answer.value.runs });
  });
  // The title counts the runs: read again when it changes.
  useEffect(() => void load(day), [day, title]);
  const runs = read?.day === day ? read.runs : [];
  return (
    <>
      <h3>{title}</h3>
      <ErrorLine text={error} />
      <ul className={styles.runs}>
        {runs.slice(0, RUNS_SHOWN).map(({ state, ref, at }) => (
          <li key={`${at} ${ref} ${state}`}>
            <Mark done={0.5} state={state} />
            <span className={styles.took}>{clockText(at)}</span>
            <span title={ref}>{ref}</span>
            <span className={styles.hidden}>{stateText(state, t)}</span>
          </li>
        ))}
        {runs.length > RUNS_SHOWN ? <li className={styles.took}>{t("earlier", runs.length - RUNS_SHOWN)}</li> : null}
      </ul>
    </>
  );
}

type ChangesProps = RowProps & { readonly people: readonly Change[]; readonly bots: readonly Change[]; readonly repo: string };

function Changes({ people, bots, repo, ...row }: ChangesProps) {
  const { t } = useMessages(messages);
  const [all, setAll] = useState(false);
  const [merged, setMerged] = useState("");
  const rows = people.toSorted((a, b) => needOf(a).rank - needOf(b).rank || b.updatedAt - a.updatedAt);
  const ready = bots.filter(({ state, merge, draft }) => state === "passed" && merge !== "conflict" && !draft).length;
  return (
    <>
      {rows.length === 0 && bots.length === 0 ? <p className={styles.quiet}>{t("noChanges")}</p> : null}
      <ul className={styles.list}>
        {rows.slice(0, all ? undefined : CHANGES_SHOWN).map((change) => (
          <ChangeRow {...row} change={change} inProject key={change.id} />
        ))}
      </ul>
      {rows.length > CHANGES_SHOWN && !all ? <More onClick={() => setAll(true)}>{t("showMore", rows.length - CHANGES_SHOWN)}</More> : null}
      {bots.length === 0 ? null : (
        <div className={styles.bots}>
          {ready === 0 ? (
            <span>{t("botCount", bots.length)}</span>
          ) : (
            <ConfirmPopover
              act={t("merge")}
              onConfirm={async (ctx) => {
                const { merged, left } = await row.plain.mergeBots({ repo }, ctx);
                setMerged(t("mergedBots", merged, left));
              }}
              text={t("mergeBotsText")}
              title={t("mergeBotsTitle", ready)}
              trigger={
                <Button density="compact" hierarchy="tertiary" semantic="neutral">
                  {t("mergeBots", ready, bots.length)}
                </Button>
              }
            />
          )}
          <span role="status">{merged}</span>
        </div>
      )}
    </>
  );
}
