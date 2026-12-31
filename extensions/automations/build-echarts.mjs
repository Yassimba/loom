// Writes vendor/ with only the parts of ECharts we use. The whole package is 60 MB, too much for everyone who installs Loom.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

const VERSION = "6.1.0";
const vendor = join(import.meta.dirname, "vendor");
const temporary = await mkdtemp(join(tmpdir(), "automations-"));
await writeFile(join(temporary, "package.json"), "{}");
execFileSync("npm", ["install", "--ignore-scripts", "--no-audit", "--no-fund", `echarts@${VERSION}`, "esbuild@0.28.2"], { cwd: temporary, stdio: "inherit" });
const { build } = createRequire(join(temporary, "package.json"))("esbuild");
const { outputFiles } = await build({
  stdin: {
    // SVG can use the theme's CSS variables, so charts follow light and dark mode.
    contents: `
      import { CustomChart } from "echarts/charts";
      import { GridComponent, TooltipComponent } from "echarts/components";
      import { init, use } from "echarts/core";
      import { SVGRenderer } from "echarts/renderers";
      use([CustomChart, GridComponent, SVGRenderer, TooltipComponent]);
      export { init };`,
    resolveDir: temporary,
  },
  write: false,
  bundle: true,
  format: "iife",
  globalName: "loomECharts",
  minify: true,
  target: "es2022",
  legalComments: "none",
  banner: { js: `// echarts ${VERSION}, Apache-2.0: see LICENSE and NOTICE. Made by build-echarts.mjs.` },
});
const script = outputFiles[0].contents;
const digest = createHash("sha256").update(script).digest("hex").slice(0, 16);
await mkdir(vendor, { recursive: true });
await writeFile(join(vendor, "echarts.js.gz"), gzipSync(script, { level: 9 }));
await writeFile(join(vendor, "address.ts"), `// Written by build-echarts.mjs.\nexport const SCRIPT_PATH = "/x/yassimba.automations/echarts-${digest}.js";\n`);
for (const name of ["LICENSE", "NOTICE"]) await copyFile(join(temporary, "node_modules/echarts", name), join(vendor, name));
await rm(temporary, { recursive: true, force: true });
