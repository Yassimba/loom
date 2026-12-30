// Writes vendor/echarts.js.gz with only the parts of ECharts that charts.ts needs. The whole package is 60 MB.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

const VERSION = "6.1.0";
const vendor = join(import.meta.dirname, "vendor");
const temporary = await mkdtemp(join(tmpdir(), "genui-echarts-"));
await writeFile(join(temporary, "package.json"), "{}");
execFileSync("npm", ["install", "--ignore-scripts", "--no-audit", "--no-fund", `echarts@${VERSION}`, "esbuild@0.28.2"], { cwd: temporary, stdio: "inherit" });
const { build } = createRequire(join(temporary, "package.json"))("esbuild");
const { outputFiles } = await build({
  stdin: {
    contents: `
      import { BarChart, BoxplotChart, FunnelChart, GaugeChart, GraphChart, HeatmapChart, LineChart, PieChart, RadarChart, SankeyChart, ScatterChart, SunburstChart, TreeChart, TreemapChart } from "echarts/charts";
      import { AriaComponent, CalendarComponent, DataZoomSliderComponent, GridComponent, LegendComponent, LegendScrollComponent, MarkLineComponent, RadarComponent, TooltipComponent, VisualMapContinuousComponent } from "echarts/components";
      import { init, use } from "echarts/core";
      import { SVGRenderer } from "echarts/renderers";
      use([BarChart, BoxplotChart, FunnelChart, GaugeChart, GraphChart, HeatmapChart, LineChart, PieChart, RadarChart, SankeyChart, ScatterChart, SunburstChart, TreeChart, TreemapChart, AriaComponent, CalendarComponent, DataZoomSliderComponent, GridComponent, LegendComponent, LegendScrollComponent, MarkLineComponent, RadarComponent, SVGRenderer, TooltipComponent, VisualMapContinuousComponent]);
      export { init };`,
    resolveDir: temporary,
  },
  write: false,
  bundle: true,
  format: "iife",
  globalName: "loomGenuiECharts",
  minify: true,
  target: "es2022",
  legalComments: "none",
  banner: { js: `// echarts ${VERSION}, Apache-2.0: see LICENSE and NOTICE. Made by build-echarts.mjs.` },
});
const script = outputFiles[0].contents;
const digest = createHash("sha256").update(script).digest("hex").slice(0, 16);
await mkdir(vendor, { recursive: true });
await writeFile(join(vendor, "echarts.js.gz"), gzipSync(script, { level: 9 }));
await writeFile(
  join(vendor, "echarts-address.ts"),
  // Keep the path fixed, as in build-openui.mjs.
  `// Written by build-echarts.mjs.\nexport const ECHARTS_PATH = "/x/yassimba.genui/echarts.js";\nexport const ECHARTS_VERSION = "${digest}";\n`,
);
for (const name of ["LICENSE", "NOTICE"]) await copyFile(join(temporary, "node_modules/echarts", name), join(vendor, `ECHARTS-${name}`));
await rm(temporary, { recursive: true, force: true });
