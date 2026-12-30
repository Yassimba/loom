import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { type ComponentType, useEffect, useRef, useState } from "react";
import { useDark } from "../whiteboard/use-dark.ts";
import * as options from "./chart-options.ts";
import * as charts from "./charts.ts";
import type { Component } from "./contract.ts";
import { genuiExtension, type RendererProps } from "./contract.web.ts";
import type { EChart } from "./echarts.d.ts";
import { useECharts } from "./load.ts";
import { messages } from "./messages.ts";
import { TooOld } from "./too-old.tsx";

const COLORS = {
  text: "text-primary",
  muted: "text-secondary",
  line: "border-secondary",
  surface: "background-canvas",
} as const;

/** Draws each color to read it as hex, because a browser may keep it as `oklch(...)`, which ECharts can't read. */
function lookOf(host: HTMLElement): options.Look {
  const paper = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true })!;
  const probe = host.appendChild(document.createElement("i"));
  const hex = (name: string) => {
    probe.style.color = `var(--semantic-color-${name})`;
    paper.clearRect(0, 0, 1, 1);
    paper.fillStyle = getComputedStyle(probe).color;
    paper.fillRect(0, 0, 1, 1);
    const [red = 0, green = 0, blue = 0, alpha = 255] = paper.getImageData(0, 0, 1, 1).data;
    return `rgba(${red},${green},${blue},${alpha / 255})`;
  };
  const colors = Object.fromEntries(Object.entries(COLORS).map(([name, token]) => [name, hex(token)])) as Record<keyof typeof COLORS, string>;
  probe.remove();
  return { ...colors, font: getComputedStyle(host).fontFamily };
}

type Pick = Readonly<Record<string, unknown>>;
type DrawingProps = { readonly parameters: object; readonly draw: (look: options.Look) => options.Drawing; readonly onPick: (pick: Pick) => void };

function Drawing({ parameters, draw, onPick }: DrawingProps) {
  const { t } = useMessages(messages);
  const isDark = useDark();
  const echarts = useECharts(true);
  const host = useRef<HTMLDivElement>(null);
  const chart = useRef<EChart>(undefined);
  const latest = useRef(onPick);
  latest.current = onPick;
  const [height, setHeight] = useState<number>();
  const isReady = echarts !== undefined && echarts !== "failed";

  useEffect(() => {
    if (!isReady || !host.current) return;
    const made = echarts.init(host.current, null, { renderer: "svg" });
    chart.current = made;
    made.on("click", ({ data }) => {
      const pick = (data as { pick?: Pick } | undefined)?.pick;
      if (pick) latest.current(pick);
    });
    const observer = new ResizeObserver(() => made.resize());
    observer.observe(host.current);
    return () => {
      observer.disconnect();
      made.dispose();
      chart.current = undefined;
    };
  }, [isReady]);

  const asked = JSON.stringify(parameters);
  useEffect(() => {
    if (!chart.current || !host.current) return;
    const { height, option } = draw(lookOf(host.current));
    // At once, so that ECharts measures the new height.
    host.current.style.height = `${height}px`;
    setHeight(height);
    chart.current.resize();
    const isCalm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    chart.current.setOption({ ...option, animation: !isCalm }, { replaceMerge: ["series"] });
  }, [isReady, isDark, asked]);

  if (echarts === "failed") return <TooOld />;
  return (
    <>
      {!isReady && <p aria-busy="true">{t("loading")}</p>}
      <div data-genui-chart ref={host} style={{ width: "100%", height }} />
    </>
  );
}

function viewOf<P extends object>(draw: (parameters: P, look: options.Look) => options.Drawing): ComponentType<RendererProps<P, undefined>> {
  return function View({ parameters, set }) {
    const now = parameters as Pick;
    // A second click on the same thing lets go of it.
    const onPick = (pick: Pick) => {
      const isSame = Object.entries(pick).every(([field, value]) => now[field] === value);
      for (const [field, value] of Object.entries(pick)) set(field as keyof P, (isSame ? "" : value) as P[keyof P]);
    };
    return <Drawing draw={(look) => draw(parameters, look)} onPick={onPick} parameters={parameters} />;
  };
}

export const chartRenderers = genuiExtension((genui) => {
  const register = <P extends object>(component: Component<P, undefined>, draw: (parameters: P, look: options.Look) => options.Drawing) =>
    genui.registerRenderer(component, viewOf(draw));
  register(charts.Chart, options.chart);
  register(charts.Heatmap, options.heatmap);
  register(charts.CalendarHeatmap, options.calendarHeatmap);
  register(charts.Sankey, options.sankey);
  register(charts.Treemap, options.treemap);
  register(charts.Sunburst, options.sunburst);
  register(charts.Tree, options.tree);
  register(charts.Network, options.network);
  register(charts.Gauge, options.gauge);
  register(charts.Radar, options.radar);
  register(charts.Boxplot, options.boxplot);
  register(charts.Funnel, options.funnel);
});
