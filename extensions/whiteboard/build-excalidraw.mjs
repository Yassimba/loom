// Writes vendor/, in two parts:
// - excalidraw.js.gz: Excalidraw and its look as one script, that server.ts serves when a board opens. Pi Roam loads a
//   plugin's own page code on every page, and Excalidraw is too big for that.
// - element.js: the part of Excalidraw that measures and attaches, which src/drawing.ts uses where there is no page.
// To update them, change both versions together and run `npm run build -w whiteboard`.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

const VERSION = "0.18.1";
// Only published as builds of a commit: this one stores elements as VERSION does.
const ELEMENT_VERSION = "0.18.0-f0063e113";
const vendor = join(import.meta.dirname, "vendor");
// Never in this repo's node_modules: it would bring a second React there, and Pi Roam's pages break in the tests.
const temporary = await mkdtemp(join(tmpdir(), "whiteboard-"));
await writeFile(join(temporary, "package.json"), "{}");
const parts = ["element", "math"].map((name) => `@excalidraw/${name}@${ELEMENT_VERSION}`);
const packages = [`@excalidraw/excalidraw@${VERSION}`, ...parts, "react@19", "react-dom@19", "esbuild@0.28.2"];
execFileSync("npm", ["install", "--ignore-scripts", "--no-audit", "--no-fund", ...packages], { cwd: temporary, stdio: "inherit" });
const { build } = createRequire(join(temporary, "package.json"))("esbuild");
const dist = join(temporary, "node_modules/@excalidraw/excalidraw/dist/prod");
const FONTS = ["Excalifont", "Nunito", "ComicShanns", "Lilita"];

/** `text` with `from` replaced, failing the build when an update of Excalidraw no longer has it. */
function replaced(text, from, to, what) {
  const next = text.replace(from, to);
  if (next === text) throw new Error(`Excalidraw changed: ${what} not found`);
  return next;
}

const plugin = {
  name: "whiteboard",
  setup(builder) {
    // The page's own React, handed over by load.ts: two Reacts on one page break hooks.
    builder.onResolve({ filter: /^react(-dom)?(\/|$)/ }, ({ path }) => ({ path, namespace: "host" }));
    builder.onLoad({ filter: /.*/, namespace: "host" }, ({ path }) => ({
      contents: `module.exports = globalThis.loomWhiteboard.host[${JSON.stringify(path)}];`,
    }));
    // Mermaid and the other languages would triple the size.
    builder.onResolve({ filter: /mermaid-to-excalidraw|\/locales\// }, ({ path }) =>
      path.includes("/locales/en-") ? undefined : { path, namespace: "left-out" },
    );
    builder.onLoad({ filter: /.*/, namespace: "left-out" }, () => ({ contents: "export default {};" }));
    builder.onLoad({ filter: /@excalidraw\/excalidraw\/dist\/prod\/[^/]+\.js$/ }, async ({ path }) => {
      let contents = await readFile(path, "utf8");
      if (contents.includes("./fonts/Nunito/")) {
        const uris = [...contents.matchAll(/"(\.\/fonts\/(\w+)\/[^"]+\.woff2)"/g)].filter(([, , family]) => FONTS.includes(family));
        if (uris.length === 0) throw new Error("Excalidraw changed: its fonts not found");
        for (const [quoted, uri] of uris)
          contents = contents.replaceAll(quoted, JSON.stringify(`data:font/woff2;base64,${(await readFile(join(dist, uri))).toString("base64")}`));
        // A board beside a chat is narrow: keep the desktop layout down to a phone's width.
        contents = replaced(contents, /=730,(\w+)=1e3,/, "=480,$1=1e3,", "its phone breakpoint");
      }
      return { contents, loader: "js" };
    });
  },
};

// The page's font serves its interface: its own is a file the page may not load.
const css = replaced(await readFile(join(dist, "index.css"), "utf8"), /@font-face\{[^}]*\}/g, "", "its interface font");

const { outputFiles } = await build({
  stdin: {
    contents: `export const css = ${JSON.stringify(css)}; export { Excalidraw, MainMenu, CaptureUpdateAction, exportToCanvas, reconcileElements, restoreElements, zoomToFitBounds } from "@excalidraw/excalidraw";`,
    resolveDir: temporary,
  },
  write: false,
  bundle: true,
  format: "iife",
  globalName: "loomWhiteboard.excalidraw",
  minify: true,
  target: "es2022",
  conditions: ["production"],
  define: { "process.env.NODE_ENV": '"production"', "import.meta.url": "document.baseURI" },
  legalComments: "none",
  banner: { js: `// @excalidraw/excalidraw ${VERSION}, MIT: see LICENSE. Made by build-excalidraw.mjs.` },
  logOverride: { "import-is-undefined": "silent" },
  plugins: [plugin],
});
const script = outputFiles[0].contents;
await writeFile(join(vendor, "excalidraw.js.gz"), gzipSync(script, { level: 9 }));
const digest = createHash("sha256").update(script).digest("hex").slice(0, 16);
await writeFile(
  join(vendor, "address.ts"),
  `// Written by build-excalidraw.mjs.\nexport const SCRIPT_PATH = "/x/yassimba.whiteboard/excalidraw-${digest}.js";\n`,
);

await build({
  stdin: {
    contents: `export { measureText, newTextElement, redrawTextBoundingBox, Scene, setCustomTextMetricsProvider, updateBoundElements, wrapText } from "@excalidraw/element";`,
    resolveDir: temporary,
  },
  outfile: join(vendor, "element.js"),
  bundle: true,
  format: "esm",
  minify: true,
  target: "es2022",
  conditions: ["production"],
  define: { "process.env.NODE_ENV": '"production"', "import.meta.env": "{}", window: "globalThis" },
  legalComments: "none",
  banner: { js: `// @excalidraw/element ${ELEMENT_VERSION}, MIT: see LICENSE. Made by build-excalidraw.mjs.` },
  // Its packages name files of each other that they do not export.
  absWorkingDir: temporary,
  alias: { "@excalidraw/math/ellipse": "@excalidraw/math" },
});
await rm(temporary, { recursive: true, force: true });
