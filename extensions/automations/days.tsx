// Four weeks of an automation, a cell for each day: how its runs went, and which days have one planned. The look is
// Turbine's: a good day is quiet, a fault is strong and has a cross, so that it is not its colour alone.
import { useMemo } from "react";
import styles from "./automations.module.css";
import { Chart } from "./chart.tsx";
import type { Day } from "./contract.ts";
import type { DrawApi, Shape } from "./echarts.d.ts";
import { dayOf } from "./src/draft.ts";
import type { T } from "./words.ts";

const PAST = 20;
const COMING = 7;
/** Between two cells. The chart is this much wider than its place, so that the last cell ends where the place does: `--gap` in the styles. */
const GAP = 4;
/** Higher ones would outweigh the reports under them. */
const HEIGHT_MAX = 20;
const COLORS = {
  done: "var(--semantic-color-text-positive)",
  failed: "var(--semantic-color-text-negative)",
  quiet: "var(--semantic-color-icon-secondary)",
  none: "var(--semantic-color-background-fill-secondary)",
};
const HOVER = { lineWidth: 1.5, stroke: "var(--semantic-color-text-primary)" };
const HIDDEN = { axisLabel: { show: false }, axisLine: { show: false }, axisTick: { show: false }, splitLine: { show: false }, axisPointer: { show: false } };

type Cell = { readonly date: Date; readonly day: Day | undefined; readonly planned: boolean };
export type DaysProps = { readonly days: readonly Day[]; readonly planned: readonly string[]; readonly now: number; readonly t: T };

function cellsOf({ days, planned, now }: Omit<DaysProps, "t">): Cell[] {
  const known = new Map(days.map((day) => [day.day, day]));
  return Array.from({ length: PAST + 1 + COMING }, (_, at) => {
    const date = new Date(now);
    date.setHours(12, 0, 0, 0);
    date.setDate(date.getDate() + at - PAST);
    const key = dayOf(date);
    return { date, day: known.get(key), planned: planned.includes(key) };
  });
}

const runsOf = ({ done, quiet, skipped, failed }: Day) => done + quiet + skipped + failed;

/** Colour says how it went, its strength how much of it there was. */
function fillOf(day: Day | undefined, most: number): { fill: string; opacity: number } {
  if (day === undefined) return { fill: COLORS.none, opacity: 1 };
  if (day.failed > 0) return { fill: COLORS.failed, opacity: 0.6 + (0.4 * day.failed) / runsOf(day) };
  if (day.done > 0) return { fill: COLORS.done, opacity: 0.45 + (most > 1 ? (0.45 * (day.done - 1)) / (most - 1) : 0) };
  return { fill: COLORS.quiet, opacity: 0.45 };
}

function draw({ day, planned }: Cell, most: number, box: { x: number; y: number; width: number; height: number }): Shape {
  if (day === undefined && planned) {
    // The border is on the edge, so half of it is outside.
    const shape = { x: box.x + 0.5, y: box.y + 0.5, width: box.width - 1, height: box.height - 1, r: 2 };
    const style = { fill: "transparent", lineWidth: 1, stroke: "var(--semantic-color-border-primary)" };
    return { type: "rect", shape, style, emphasis: { style: { ...style, ...HOVER } } };
  }
  const style = fillOf(day, most);
  const rect: Shape = { type: "rect", shape: { ...box, r: 2 }, style, emphasis: { style: { ...style, ...HOVER } } };
  if (day === undefined || day.failed === 0 || box.width < 7) return rect;
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  const arm = Math.min(box.width / 5, 4);
  const line = (slope: number): Shape => ({
    type: "line",
    silent: true,
    shape: { x1: x - arm, x2: x + arm, y1: y - arm * slope, y2: y + arm * slope },
    style: { lineWidth: 1.5, stroke: "var(--semantic-color-background-canvas)" },
  });
  return { type: "group", children: [rect, line(1), line(-1)] };
}

export function DaysChart({ days, planned, now, t, big = false }: DaysProps & { readonly big?: boolean }) {
  // Only another day or another run draws it again, not each tick of the clock.
  const key = JSON.stringify([days, planned, dayOf(new Date(now))]);
  const option = useMemo(() => {
    const cells = cellsOf({ days, planned, now });
    const most = Math.max(1, ...days.map((day) => day.done));
    return {
      grid: { left: 0, right: 0, top: 0, bottom: 0, outerBoundsMode: "none" },
      xAxis: { ...HIDDEN, type: "category", data: cells.map(({ date }) => dayOf(date)) },
      yAxis: { ...HIDDEN, type: "category", data: [""] },
      series: [
        {
          type: "custom",
          data: cells.map((_, at) => [at, 0]),
          renderItem: (_: unknown, api: DrawApi) => {
            const [middle = 0, center = 0] = api.coord([api.value(0), 0]);
            const [slot = 0] = api.size([1, 1]);
            const width = Math.max(slot - GAP, 2);
            const height = Math.min(width, HEIGHT_MAX);
            const cell = cells[api.value(0)];
            return cell && draw(cell, most, { x: middle - slot / 2, y: center - height / 2, width, height });
          },
        },
      ],
      tooltip: {
        // The row hides what is outside it.
        appendTo: "body",
        transitionDuration: 0,
        padding: [6, 10],
        backgroundColor: "var(--semantic-color-background-canvas)",
        borderColor: "var(--semantic-color-border-primary)",
        textStyle: { color: "var(--semantic-color-text-primary)", fontSize: 13 },
        formatter: ({ dataIndex }: { dataIndex: number }) => {
          const cell = cells[dataIndex];
          if (cell === undefined) return "";
          const box = document.createElement("div");
          const title = document.createElement("b");
          title.textContent = cell.date.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
          box.append(title, document.createElement("br"), dayText(cell, t));
          return box;
        },
      },
    };
  }, [key, t]);
  return <Chart className={big ? styles.bigCells : styles.cells} option={option} />;
}

function countsText(counts: Omit<Day, "day">, t: T): string[] {
  return [
    ...(counts.failed > 0 ? [t("countFailed", counts.failed)] : []),
    ...(counts.done > 0 ? [t("countDone", counts.done)] : []),
    ...(counts.quiet > 0 ? [t("countQuiet", counts.quiet)] : []),
    ...(counts.skipped > 0 ? [t("countSkipped", counts.skipped)] : []),
  ];
}

function dayText({ day, planned }: Cell, t: T): string {
  const said = [...(day === undefined ? [] : countsText(day, t)), ...(planned ? [t("planned")] : [])];
  return said.length === 0 ? t("noRunsThen") : said.join(", ");
}

/** The same in words. */
export function daysText(days: readonly Day[], now: number, t: T): string {
  const first = new Date(now);
  first.setDate(first.getDate() - PAST);
  const sum = { done: 0, quiet: 0, skipped: 0, failed: 0 };
  for (const day of days.filter((each) => each.day >= dayOf(first))) {
    for (const state of ["done", "quiet", "skipped", "failed"] as const) sum[state] += day[state];
  }
  return t("threeWeeks", countsText(sum, t).join(", ") || t("noRunsThen"));
}

/** Above the cells: today, and with `dates` each week before it. */
export function DaysAxis({ now, t, dates = true }: Pick<DaysProps, "now" | "t"> & { readonly dates?: boolean }) {
  const cells = cellsOf({ days: [], planned: [], now });
  return (
    <span aria-hidden className={styles.axis}>
      {cells.map(({ date }, at) =>
        at === PAST || (dates && at < PAST && (PAST - at) % 7 === 0) ? (
          <span key={dayOf(date)} style={{ insetInlineStart: `${(at / cells.length) * 100}%` }}>
            {at === PAST ? t("today") : date.toLocaleDateString(undefined, { day: "numeric", month: "short" })}
          </span>
        ) : null,
      )}
    </span>
  );
}
