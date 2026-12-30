import { useEffect, useRef } from "react";
import type { EChart, ECharts } from "./echarts.d.ts";
import { SCRIPT_PATH } from "./vendor/address.ts";

let loading: Promise<ECharts> | undefined;

/** Loads ECharts with the first chart: it is too big for every page to load. */
function load(): Promise<ECharts> {
  if (globalThis.loomECharts) return Promise.resolve(globalThis.loomECharts);
  loading ??= new Promise<ECharts>((resolve, reject) => {
    const failed = () => {
      // The next chart tries again.
      loading = undefined;
      reject(new Error("automations: ECharts did not load"));
    };
    const element = Object.assign(document.createElement("script"), { src: SCRIPT_PATH });
    element.addEventListener("load", () => (globalThis.loomECharts ? resolve(globalThis.loomECharts) : failed()));
    element.addEventListener("error", failed);
    document.head.append(element);
  });
  return loading;
}

/** A picture as wide as its place. Say the same in words beside it, for who doesn't see it. */
export function Chart({ option, className }: { readonly option: object; readonly className: string | undefined }) {
  const host = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const element = host.current;
    if (element === null) return;
    let chart: EChart | undefined;
    let gone = false;
    const observer = new ResizeObserver(() => chart?.resize());
    load().then(
      ({ init }) => {
        if (gone) return;
        chart = init(element, null, { renderer: "svg" });
        chart.setOption({ animation: false, textStyle: { fontFamily: getComputedStyle(element).fontFamily }, ...option });
        observer.observe(element);
      },
      // The words beside it still say it.
      () => {},
    );
    return () => {
      gone = true;
      observer.disconnect();
      chart?.dispose();
    };
  }, [option]);
  return <span aria-hidden className={className} ref={host} />;
}
