// Turns the parameters of a chart into ECharts' options. An item's `pick` says which `$variable` a click on it sets.
import type { Static } from "@earendil-works/pi-roam/v1";
import type * as charts from "./charts.ts";
import type { Pointed } from "./echarts.d.ts";

type Of<C extends { parameters: unknown }> = Static<C["parameters"] & object>;
type Row = Readonly<Record<string, unknown>>;
/** Colors as hex, because ECharts mixes them and can't read CSS variables. */
export type Look = {
  readonly text: string;
  readonly muted: string;
  readonly line: string;
  readonly surface: string;
  readonly font: string;
};
/** The same as `chart1` to `chart6` in OpenUI's parts. */
export const COLORS = ["#0285ff", "#00a67d", "#8b5cf6", "#f4a340", "#e46d91", "#4b9ca6"];
export const DANGER = "#e5484d";
const ZONES = { success: COLORS[1], warning: COLORS[3], danger: DANGER };

const FADED = 0.3;
const ZOOM_FROM = 60;
const LABELS_TO = 120;
const HEIGHT = 260;

const words = (value: unknown) => String(value ?? "");
const amount = (value: unknown): number | null => (value === null || value === undefined || value === "" || Number.isNaN(Number(value)) ? null : Number(value));
const unique = (values: readonly string[]) => [...new Set(values)];
const full = (value: unknown, unit = "") => {
  const number = amount(value);
  return number === null ? "–" : `${number.toLocaleString(undefined, { maximumFractionDigits: 2 })}${unit && (unit === "%" ? "" : " ") + unit}`;
};
const short = (value: number) => value.toLocaleString(undefined, { notation: Math.abs(value) >= 10_000 ? "compact" : "standard", maximumFractionDigits: 2 });
const fade = (picked: unknown, own: unknown) => (picked === undefined || picked === own ? {} : { itemStyle: { opacity: FADED } });

const base = (look: Look, unit?: string) => ({
  color: COLORS,
  aria: { enabled: true },
  animationDuration: 300,
  animationDurationUpdate: 300,
  textStyle: { fontFamily: look.font, color: look.text },
  tooltip: {
    // As text in the drawing: Pi's page blocks the styles in ECharts' HTML.
    renderMode: "richText",
    confine: true,
    backgroundColor: look.surface,
    borderColor: look.line,
    textStyle: { color: look.text, fontSize: 13 },
    valueFormatter: (value: unknown) => full(value, unit),
  },
});
const legend = (look: Look, isShown: boolean) => ({
  show: isShown,
  type: "scroll",
  triggerEvent: true,
  bottom: 0,
  icon: "circle",
  itemWidth: 8,
  itemHeight: 8,
  textStyle: { color: look.muted },
});
const labels = (look: Look) => ({ color: look.muted, hideOverlap: true });
const category = (look: Look, data: readonly string[]) => ({
  type: "category",
  triggerEvent: true,
  data,
  axisLabel: labels(look),
  axisTick: { show: false },
  axisLine: { lineStyle: { color: look.line } },
});
const grid = (bottom: number, top = 16) => ({ left: 4, right: 12, top, bottom, outerBoundsMode: "same", outerBoundsContain: "axisLabel" });
const scale = (look: Look, values: readonly number[], where: object) => {
  const low = values.reduce((least, value) => Math.min(least, value), 0);
  const high = values.reduce((most, value) => Math.max(most, value), low);
  return {
    min: low,
    max: high > low ? high : low + 1,
    calculable: false,
    orient: "horizontal",
    itemWidth: 10,
    itemHeight: 90,
    text: [short(high), short(low)],
    textStyle: { color: look.muted },
    inRange: { color: [look.line, COLORS[0]] },
    ...where,
  };
};

/** Names a bar, point or link for other plugins, such as Annotate anything: "Tue, trips: 8". */
export function nameOf({ componentType, seriesType, name, seriesName, value, dataType, data }: Pointed): string {
  if (componentType === "legend") return `Legend “${value ?? name}”`;
  if (componentType !== undefined && componentType !== "series") return `Axis “${value ?? name}”`;
  const link = dataType === "edge" ? (data as { source?: unknown; target?: unknown; named?: string } | undefined) : undefined;
  if (link?.named !== undefined) return link.named;
  // ECharts makes up a name with a \0 for a series without one.
  const named = link ? [`${words(link.source)} → ${words(link.target)}`] : [name, seriesName].filter((each) => each && !each.includes("\0"));
  const values = Array.isArray(value) ? value : [value];
  // These hold the values of a whole shape, not of the spot under the pointer.
  const isShape = seriesType === "radar" || values.length > 3;
  const shown = isShape ? [] : name && !link ? values.slice(-1) : values;
  return [named.join(", "), shown.filter((each) => each !== undefined && each !== null).join(", ")].filter(Boolean).join(": ");
}

export type Drawing = { readonly height: number; readonly option: object };

export function chart(given: Of<typeof charts.Chart>, look: Look): Drawing {
  const { type, rows, x, series, picked, unit, height = HEIGHT } = given;
  if (type === "pie" || type === "donut") {
    const [field = ""] = series;
    const data = rows.map((row) => ({ name: words(row[x]), value: amount(row[field]), pick: { picked: row[x] }, ...fade(picked, row[x]) }));
    return {
      height,
      option: {
        ...base(look, unit),
        legend: legend(look, true),
        series: [
          {
            id: "0",
            type: "pie",
            percentPrecision: 1,
            radius: type === "donut" ? ["45%", "72%"] : "72%",
            center: ["50%", "44%"],
            itemStyle: { borderColor: look.surface, borderWidth: 2 },
            label: { formatter: "{d}%", color: look.text },
            data,
          },
        ],
      },
    };
  }
  if (type === "scatter") {
    const value = {
      type: "value",
      triggerEvent: true,
      scale: true,
      axisLabel: { ...labels(look), formatter: short },
      splitLine: { lineStyle: { color: look.line } },
    };
    return {
      height,
      option: {
        ...base(look, unit),
        legend: legend(look, series.length > 1),
        grid: { ...grid(series.length > 1 ? 32 : 8, 28), outerBoundsContain: "all" },
        xAxis: { ...value, name: x, nameLocation: "middle", nameGap: 28, nameTextStyle: { color: look.muted } },
        yAxis: { ...value, ...(series.length === 1 && { name: series[0], nameTextStyle: { color: look.muted, align: "left" } }) },
        series: series.map((field, at) => ({
          id: String(at),
          name: field,
          type: "scatter",
          data: rows.map((row) => ({ value: [amount(row[x]), amount(row[field])], pick: { picked: row[x] }, ...fade(picked, row[x]) })),
        })),
      },
    };
  }
  return { height, option: axes(given, look) };
}

function axes({ type, rows, x, series, picked, unit, stacked, horizontal, lines = [], right = [], marks = [] }: Of<typeof charts.Chart>, look: Look): object {
  const isLong = rows.length > ZOOM_FROM && !horizontal;
  const hasLegend = series.length > 1;
  const names = {
    ...category(
      look,
      rows.map((row) => words(row[x])),
    ),
    ...(horizontal && { inverse: true }),
  };
  const value = (isRight: boolean) => ({
    type: "value",
    triggerEvent: true,
    axisLabel: { ...labels(look), formatter: short },
    splitLine: { show: !isRight, lineStyle: { color: look.line } },
    // The axis counts the marks as values, with some room above, or a limit falls off the chart or on its edge.
    ...(!isRight && marks.length > 0 && { dataMin: Math.min(0, ...marks.map(({ at }) => at)), dataMax: Math.max(0, ...marks.map(({ at }) => at * 1.05)) }),
  });
  const values = right.length > 0 ? [value(false), value(true)] : value(false);
  const bottom = (hasLegend ? 32 : 8) + (isLong ? 36 : 0);
  return {
    ...base(look, unit),
    tooltip: { ...base(look, unit).tooltip, trigger: "axis" },
    legend: legend(look, hasLegend),
    grid: grid(bottom),
    dataZoom: isLong ? [{ type: "slider", height: 20, bottom: hasLegend ? 32 : 8, borderColor: look.line, textStyle: { color: look.muted } }] : [],
    xAxis: horizontal ? values : names,
    yAxis: horizontal ? names : values,
    series: series.map((field, at) => {
      const isBar = type === "bar" && !lines.includes(field);
      return {
        id: String(at),
        name: field,
        type: isBar ? "bar" : "line",
        ...(right.includes(field) && { [horizontal ? "xAxisIndex" : "yAxisIndex"]: 1 }),
        ...(stacked && !lines.includes(field) && { stack: "all" }),
        ...(type === "area" && { areaStyle: { opacity: 0.2 } }),
        ...(isBar ? { barMaxWidth: 48, itemStyle: { borderRadius: stacked ? 0 : 3 } } : { showSymbol: rows.length <= ZOOM_FROM, symbolSize: 7 }),
        ...(at === 0 &&
          marks.length > 0 && {
            markLine: {
              symbol: "none",
              silent: true,
              lineStyle: { color: DANGER, type: "dashed" },
              label: { color: look.text, formatter: "{b}", position: horizontal ? "end" : "insideEndTop" },
              data: marks.map(({ at, label }) => ({ name: label, [horizontal ? "xAxis" : "yAxis"]: at })),
            },
          }),
        data: rows.map((row) => ({ value: amount(row[field]), pick: { picked: row[x] }, ...(isBar && fade(picked, row[x])) })),
      };
    }),
  };
}

export function heatmap({ rows, x, y, value, pickedX, pickedY, unit }: Of<typeof charts.Heatmap>, look: Look): Drawing {
  const across = unique(rows.map((row) => words(row[x])));
  const down = unique(rows.map((row) => words(row[y])));
  const cells = rows.flatMap((row) => {
    const own = amount(row[value]);
    if (own === null) return [];
    const isPicked = pickedX === undefined || (pickedX === row[x] && pickedY === row[y]);
    return [
      {
        name: `${words(row[x])}, ${words(row[y])}`,
        value: [words(row[x]), words(row[y]), own],
        pick: { pickedX: row[x], pickedY: row[y] },
        itemStyle: { borderColor: look.surface, borderWidth: 2, borderRadius: 3, ...(!isPicked && { opacity: FADED }) },
      },
    ];
  });
  const plain = base(look, unit);
  return {
    height: Math.min(640, 90 + down.length * 32),
    option: {
      ...plain,
      tooltip: { ...plain.tooltip, formatter: ({ name, value }: { name: string; value: unknown[] }) => `${name}\n${full(value[2], unit)}` },
      grid: grid(36),
      xAxis: category(look, across),
      yAxis: { ...category(look, down), inverse: true },
      visualMap: scale(
        look,
        cells.map((cell) => cell.value[2] as number),
        { bottom: 0, left: "center" },
      ),
      series: [
        {
          id: "0",
          type: "heatmap",
          data: cells,
          label: { show: cells.length <= LABELS_TO && across.length <= 14, formatter: ({ value }: { value: unknown[] }) => short(Number(value[2])) },
        },
      ],
    },
  };
}

const lastDayOf = (day: string) => new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)), 0)).toISOString().slice(0, 10);

export function calendarHeatmap({ rows, date, value, picked, unit }: Of<typeof charts.CalendarHeatmap>, look: Look): Drawing {
  const days = rows.flatMap((row) => {
    const day = words(row[date]).slice(0, 10);
    const own = amount(row[value]);
    return own === null || Number.isNaN(Date.parse(day)) ? [] : [{ value: [day, own] as const, pick: { picked: row[date] }, ...fade(picked, row[date]) }];
  });
  if (days.length === 0) throw new Error("genui: no row has a day and a number");
  const sorted = days.map((day) => day.value[0]).sort();
  const years = unique(sorted.map((day) => day.slice(0, 4)));
  const plain = base(look, unit);
  return {
    height: 40 + years.length * 150,
    option: {
      ...plain,
      tooltip: { ...plain.tooltip, formatter: ({ value }: { value: unknown[] }) => `${words(value[0])}\n${full(value[1], unit)}` },
      calendar: years.map((year, at) => {
        const own = sorted.filter((day) => day.startsWith(year));
        // Whole months: a lone day would fill the whole width.
        const isPart = years.length === 1 && Number(own.at(-1)!.slice(5, 7)) - Number(own[0]!.slice(5, 7)) < 6;
        return {
          range: isPart ? [`${own[0]!.slice(0, 7)}-01`, lastDayOf(own.at(-1)!)] : year,
          top: 24 + at * 150,
          left: 36,
          ...(isPart ? { cellSize: [16, 16] } : { right: 8, cellSize: ["auto", 16] }),
          itemStyle: { color: "transparent", borderColor: look.line, borderWidth: 0.5 },
          splitLine: { lineStyle: { color: look.muted } },
          dayLabel: { firstDay: 1, color: look.muted },
          monthLabel: { color: look.muted },
          yearLabel: { show: false },
        };
      }),
      visualMap: scale(
        look,
        days.map((day) => day.value[1]),
        { bottom: 0, left: "center" },
      ),
      series: years.map((year, at) => ({
        id: year,
        type: "heatmap",
        coordinateSystem: "calendar",
        calendarIndex: at,
        data: days.filter((day) => day.value[0].startsWith(year)),
      })),
    },
  };
}

export function sankey({ links, picked, unit }: Of<typeof charts.Sankey>, look: Look): Drawing {
  const names = unique(links.flatMap(({ from, to }) => [from, to]));
  return {
    height: Math.min(640, Math.max(HEIGHT, names.length * 26)),
    option: {
      ...base(look, unit),
      series: [
        {
          id: "0",
          type: "sankey",
          // It has a slower one of its own.
          animationDuration: 300,
          left: 4,
          right: 110,
          top: 8,
          bottom: 8,
          draggable: false,
          emphasis: { focus: "adjacency" },
          label: { color: look.text },
          lineStyle: { color: "gradient", opacity: 0.35 },
          data: names.map((name, at) => ({ name, pick: { picked: name }, itemStyle: { color: COLORS[at % COLORS.length], ...fade(picked, name).itemStyle } })),
          links: links.map(({ from, to, value }) => ({
            source: from,
            target: to,
            value,
            ...(picked !== undefined && picked !== from && picked !== to && { lineStyle: { opacity: 0.08 } }),
          })),
        },
      ],
    },
  };
}

type Item = Of<typeof charts.Treemap>["items"][number];
type Branch = { name: string; value?: number; pick: { picked: string }; itemStyle?: { opacity: number }; children?: Branch[] };

export function branchesOf(items: readonly Item[], picked?: unknown): Branch[] {
  const names = new Set(items.map(({ name }) => name));
  const under = Map.groupBy(items, ({ parent }) => (parent !== undefined && names.has(parent) ? parent : ""));
  let made = 0;
  const grow = (above: string, isLit: boolean): Branch[] =>
    (under.get(above) ?? []).map(({ name, value }) => {
      made += 1;
      const lit = isLit || name === picked;
      const children = name === "" ? [] : grow(name, lit);
      return {
        name,
        ...(value !== undefined && { value }),
        pick: { picked: name },
        ...(!lit && children.every((child) => child.itemStyle) && { itemStyle: { opacity: FADED } }),
        ...(children.length > 0 && { children }),
      };
    });
  const roots = grow("", picked === undefined);
  if (made < items.length) throw new Error("genui: items are their own parent");
  return roots;
}

export function treemap({ items, picked, unit }: Of<typeof charts.Treemap>, look: Look): Drawing {
  return {
    height: 320,
    option: {
      ...base(look, unit),
      series: [
        {
          id: "0",
          type: "treemap",
          left: 0,
          right: 0,
          top: 0,
          bottom: 0,
          roam: false,
          nodeClick: false,
          breadcrumb: { show: false },
          itemStyle: { borderColor: look.surface },
          label: { formatter: ({ name, value }: { name: string; value: number }) => `${name}\n${full(value, unit)}` },
          levels: [
            { itemStyle: { gapWidth: 3, borderWidth: 0 } },
            {
              itemStyle: { gapWidth: 1 },
              upperLabel: { show: items.some(({ parent }) => parent), height: 22, color: look.text, backgroundColor: look.surface },
            },
            { colorSaturation: [0.35, 0.6], itemStyle: { gapWidth: 1 } },
          ],
          data: branchesOf(items, picked),
        },
      ],
    },
  };
}

export function sunburst({ items, picked, unit }: Of<typeof charts.Sunburst>, look: Look): Drawing {
  return {
    height: 340,
    option: {
      ...base(look, unit),
      series: [
        {
          id: "0",
          type: "sunburst",
          radius: ["18%", "95%"],
          nodeClick: false,
          itemStyle: { borderColor: look.surface, borderWidth: 2 },
          label: { minAngle: 12, overflow: "truncate" },
          data: branchesOf(items, picked),
        },
      ],
    },
  };
}

export function tree({ items, picked }: Of<typeof charts.Tree>, look: Look): Drawing {
  const roots = branchesOf(items, picked);
  const parents = new Set(items.map(({ parent }) => parent));
  const leaves = items.filter(({ name }) => !parents.has(name)).length;
  return {
    height: Math.min(720, Math.max(160, leaves * 28 + 24)),
    option: {
      ...base(look),
      tooltip: { show: false },
      series: roots.map((root, at) => ({
        id: String(at),
        type: "tree",
        data: [root],
        left: 90,
        right: 120,
        top: `${(100 / roots.length) * at + 2}%`,
        height: `${100 / roots.length - 4}%`,
        expandAndCollapse: false,
        initialTreeDepth: -1,
        symbol: "circle",
        symbolSize: 8,
        itemStyle: { color: COLORS[0], borderColor: COLORS[0] },
        lineStyle: { color: look.line, width: 1.5 },
        label: { position: "left", color: look.text, distance: 6 },
        leaves: { label: { position: "right" } },
      })),
    },
  };
}

export function network({ nodes, links, picked, layout = "force", arrows }: Of<typeof charts.Network>, look: Look): Drawing {
  const groups = unique(nodes.flatMap(({ group }) => (group === undefined ? [] : [group])));
  const near = new Set(links.flatMap(({ from, to }) => (from === picked ? [to] : to === picked ? [from] : [])));
  const labels = new Map(nodes.map(({ id, label }) => [id, label ?? id]));
  return {
    height: 360,
    option: {
      ...base(look),
      tooltip: { show: false },
      legend: legend(look, groups.length > 1),
      series: [
        {
          id: "0",
          type: "graph",
          layout: layout === "circle" ? "circular" : "force",
          force: { repulsion: 400, edgeLength: 110, gravity: 0.12, layoutAnimation: false },
          top: 24,
          bottom: groups.length > 1 ? 48 : 24,
          left: 60,
          right: 60,
          roam: false,
          symbolSize: 18,
          edgeSymbol: ["none", arrows ? "arrow" : "none"],
          edgeSymbolSize: 8,
          emphasis: { focus: "adjacency" },
          lineStyle: { color: look.muted, opacity: 0.6, width: 1.5 },
          label: { show: true, position: "bottom", color: look.text, formatter: "{b}" },
          edgeLabel: { show: links.some(({ label }) => label), color: look.muted, fontSize: 11, formatter: ({ data }: { data: Row }) => words(data.label) },
          categories: groups.map((name) => ({ name })),
          data: nodes.map(({ id, label, group }) => ({
            id,
            name: label ?? id,
            pick: { picked: id },
            ...(group !== undefined && { category: groups.indexOf(group) }),
            ...(picked !== id && !near.has(id) && fade(picked, id)),
          })),
          links: links
            .filter(({ from, to }) => labels.has(from) && labels.has(to))
            .map(({ from, to, label }) => ({
              source: from,
              target: to,
              label,
              named: `${labels.get(from)} → ${labels.get(to)}${label ? ` (${label})` : ""}`,
              ...(picked !== undefined && picked !== from && picked !== to && { lineStyle: { opacity: 0.12 } }),
            })),
        },
      ],
    },
  };
}

export function gauge({ value, max, label = "", unit, zones = [] }: Of<typeof charts.Gauge>, look: Look): Drawing {
  const top = max || 1;
  const reached = zones.find(({ to }) => value <= to) ?? zones.at(-1);
  const color = reached ? ZONES[reached.color] : COLORS[0];
  return {
    height: 200,
    option: {
      ...base(look, unit),
      tooltip: { show: false },
      series: [
        {
          id: "0",
          type: "gauge",
          startAngle: 200,
          endAngle: -20,
          center: ["50%", "62%"],
          radius: "100%",
          max: top,
          pointer: { show: false },
          progress: { show: true, width: 16, roundCap: true, itemStyle: { color } },
          axisLine: { roundCap: true, lineStyle: { width: 16, color: [[1, look.line]] } },
          axisTick: { show: false },
          splitLine: { show: false },
          axisLabel: { show: false },
          title: { color: look.muted, offsetCenter: [0, "24%"], fontSize: 13 },
          detail: { color: look.text, offsetCenter: [0, "-6%"], fontSize: 26, fontWeight: 600, formatter: () => full(value, unit) },
          data: [{ value, name: label }],
        },
      ],
    },
  };
}

export function radar({ rows, point, series, max }: Of<typeof charts.Radar>, look: Look): Drawing {
  const most = max ?? rows.reduce((top, row) => Math.max(top, ...series.map((field) => amount(row[field]) ?? 0)), 0);
  return {
    height: 320,
    option: {
      ...base(look),
      legend: legend(look, series.length > 1),
      radar: {
        triggerEvent: true,
        center: ["50%", series.length > 1 ? "46%" : "52%"],
        radius: "68%",
        indicator: rows.map((row) => ({ name: words(row[point]), max: most || 1 })),
        axisName: { color: look.muted },
        axisLine: { lineStyle: { color: look.line } },
        splitLine: { lineStyle: { color: look.line } },
        splitArea: { show: false },
      },
      series: [
        {
          id: "0",
          type: "radar",
          areaStyle: { opacity: 0.15 },
          data: series.map((field) => ({ name: field, value: rows.map((row) => amount(row[field])) })),
        },
      ],
    },
  };
}

/** [low, Q1, median, Q3, high], where low and high are the furthest values within 1.5 × the box from it. */
export function spreadOf(values: readonly number[]): { box: number[]; outside: number[] } {
  const sorted = values.toSorted((a, b) => a - b);
  const at = (part: number) => {
    const place = (sorted.length - 1) * part;
    const below = sorted[Math.floor(place)]!;
    return below + (sorted[Math.ceil(place)]! - below) * (place % 1);
  };
  const [low, middle, high] = [at(0.25), at(0.5), at(0.75)];
  const reach = (high - low) * 1.5;
  const inside = sorted.filter((value) => value >= low - reach && value <= high + reach);
  return { box: [inside[0]!, low, middle, high, inside.at(-1)!], outside: sorted.filter((value) => value < low - reach || value > high + reach) };
}

export function boxplot({ rows, group, value, picked, unit }: Of<typeof charts.Boxplot>, look: Look): Drawing {
  const groups = Map.groupBy(rows, (row) => row[group]);
  const spreads = [...groups].flatMap(([own, members]) => {
    const values = members.map((row) => amount(row[value])).filter((each) => each !== null);
    return values.length ? [{ own, ...spreadOf(values) }] : [];
  });
  const plain = base(look, unit);
  const say = (own: string, facts: readonly (readonly [string, number])[]) => [own, ...facts.map(([name, each]) => `${name}  ${full(each, unit)}`)].join("\n");
  return {
    height: HEIGHT,
    option: {
      ...plain,
      grid: grid(8),
      xAxis: category(
        look,
        spreads.map(({ own }) => words(own)),
      ),
      yAxis: {
        type: "value",
        triggerEvent: true,
        scale: true,
        axisLabel: { ...labels(look), formatter: short },
        splitLine: { lineStyle: { color: look.line } },
      },
      series: [
        {
          id: "0",
          type: "boxplot",
          boxWidth: [12, 48],
          tooltip: {
            formatter: ({ dataIndex }: { dataIndex: number }) => {
              const { own, box } = spreads[dataIndex]!;
              return say(words(own), [
                ["max", box[4]!],
                ["75%", box[3]!],
                ["median", box[2]!],
                ["25%", box[1]!],
                ["min", box[0]!],
              ]);
            },
          },
          data: spreads.map(({ own, box }) => ({
            value: box,
            pick: { picked: own },
            itemStyle: { color: `${COLORS[0]}33`, borderColor: COLORS[0], ...fade(picked, own).itemStyle },
          })),
        },
        {
          id: "1",
          type: "scatter",
          symbolSize: 6,
          itemStyle: { color: COLORS[0] },
          data: spreads.flatMap(({ own, outside }) => outside.map((each) => ({ name: words(own), value: [words(own), each], pick: { picked: own } }))),
          tooltip: { formatter: ({ name, value }: { name: string; value: unknown[] }) => `${name}\n${full(value[1], unit)}` },
        },
      ],
    },
  };
}

export function funnel({ steps, picked, unit }: Of<typeof charts.Funnel>, look: Look): Drawing {
  const first = steps[0]!.value || 1;
  return {
    height: Math.max(160, steps.length * 44),
    option: {
      ...base(look, unit),
      series: [
        {
          id: "0",
          type: "funnel",
          sort: "none",
          left: "2%",
          width: "50%",
          top: 4,
          bottom: 4,
          gap: 3,
          minSize: "4%",
          itemStyle: { borderWidth: 0 },
          label: {
            position: "right",
            color: look.text,
            formatter: ({ name, value }: { name: string; value: number }) => `${name}  ${full(value, unit)} · ${Math.round((value / first) * 100)}%`,
          },
          labelLine: { lineStyle: { color: look.line } },
          data: steps.map(({ name, value }) => ({ name, value, pick: { picked: name }, ...fade(picked, name) })),
        },
      ],
    },
  };
}
