import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";

// Update these together. OpenUI's packages accept a range of each other's versions.
const OPENUI = { "intelligent-ui-library": "0.0.7", "lang-core": "1.4.2", "react-lang": "1.4.2" };
/** Pi's page blocks the agent's own HTML and media from the web. */
const LEFT_OUT = ["HtmlView", "Image", "YouTube"];
const vendor = join(import.meta.dirname, "vendor");
// Install outside this repo, or its node_modules gets a second React. `--ignore-scripts` stops OpenUI from reporting
// the install to its makers.
const temporary = await mkdtemp(join(tmpdir(), "genui-"));
await writeFile(join(temporary, "package.json"), JSON.stringify({ overrides: { "@openuidev/lang-core": OPENUI["lang-core"] } }));
const packages = [...Object.entries(OPENUI).map(([name, version]) => `@openuidev/${name}@${version}`), "react@19", "react-dom@19", "zod@4", "esbuild@0.28.2"];
execFileSync("npm", ["install", "--ignore-scripts", "--no-audit", "--no-fund", ...packages], { cwd: temporary, stdio: "inherit" });
const { build } = createRequire(join(temporary, "package.json"))("esbuild");

const found = new Set();
const replaced = (text, what, from, to) => {
  if (!from.test(text)) return text;
  found.add(what);
  return text.replace(from, to);
};

const plugin = {
  name: "genui",
  setup(builder) {
    // Use the page's React, passed in by load.ts. Two Reacts on one page break hooks.
    builder.onResolve({ filter: /^react(-dom)?(\/|$)/ }, ({ path }) => ({ path, namespace: "host" }));
    builder.onLoad({ filter: /.*/, namespace: "host" }, ({ path }) => ({
      contents: `module.exports = globalThis.loomGenui.host[${JSON.stringify(path)}];`,
    }));
    // Formulas are drawn as MathML, which needs no KaTeX styles or fonts.
    builder.onResolve({ filter: /katex.*\.css$/ }, ({ path }) => ({ path, namespace: "left-out" }));
    builder.onLoad({ filter: /.*/, namespace: "left-out" }, () => ({ contents: "", loader: "js" }));
    builder.onLoad({ filter: /node_modules\/.*\.(js|mjs|cjs)$/ }, async ({ path }) => {
      let contents = await readFile(path, "utf8");
      // The page's security rules block <style>. in-openui.js defines an element they allow.
      contents = replaced(contents, "its style elements", /(createElement|jsx)\((["'])style\2/g, '$1("loom-genui-style"');
      contents = replaced(contents, "its @Each", /(return arr\.map\(\(item, _idx\) => \{)/, "$1 globalThis.loomGenui.each();");
      contents = replaced(contents, "its formulas", /output:\s*"htmlAndMathml"/g, 'output: "mathml"');
      return { contents, loader: "js" };
    });
  },
};
const english = {
  name: "english",
  setup: (builder) => builder.onLoad({ filter: /zod\/v4\/locales\/index\.js$/ }, () => ({ contents: "", loader: "js" })),
};
/** The parser only reads the names in a zod object. The rest of zod was most of the memory it took in each chat. */
const withoutZod = {
  name: "without-zod",
  setup(builder) {
    builder.onResolve({ filter: /^zod(\/|$)/ }, ({ path }) => ({ path, namespace: "without-zod" }));
    builder.onLoad({ filter: /.*/, namespace: "without-zod" }, () => ({
      contents: `const any = () => new Proxy(() => {}, { get: () => any(), apply: () => any() });
        export const object = (shape) => ({ shape, optional: any, _zod: { def: { type: "object" } } });
        export const literal = any;
        export const z = new Proxy({ object }, { get: (own, key) => own[key] ?? any() });`,
    }));
  },
};
const common = {
  bundle: true,
  minify: true,
  write: false,
  target: "es2022",
  legalComments: "none",
  metafile: true,
  absWorkingDir: temporary,
  define: { "process.env.NODE_ENV": '"production"', "import.meta.env": "{}", "import.meta.url": "document.baseURI" },
};
const ours = await readFile(join(import.meta.dirname, "in-openui.js"), "utf8");
const page = await build({
  ...common,
  stdin: {
    contents: `${ours}
      import { library as whole } from "@openuidev/intelligent-ui-library";
      export const library = whole.extend({ components: { remove: ${JSON.stringify(LEFT_OUT)} } });
      export { ThemeProvider } from "@openuidev/intelligent-ui-library";
      export { reactive, Renderer, useStateField } from "@openuidev/react-lang";`,
    resolveDir: temporary,
  },
  outdir: join(temporary, "out"),
  format: "iife",
  globalName: "loomGenui.openui",
  plugins: [english, plugin],
});
if (page.outputFiles.length !== 1) throw new Error("OpenUI changed: it has a stylesheet of its own now");
for (const what of ["its style elements", "its formulas", "its @Each"]) if (!found.has(what)) throw new Error(`OpenUI changed: ${what} not found`);
const versions = Object.entries(OPENUI)
  .map(([name, version]) => `@openuidev/${name} ${version}`)
  .join(", ");
const script = `// ${versions}, MIT: see LICENSE. Made by build-openui.mjs.\n${page.outputFiles[0].text}`;
await writeFile(join(vendor, "openui.js.gz"), gzipSync(script, { level: 9 }));
const digest = createHash("sha256").update(script).digest("hex").slice(0, 16);
await writeFile(
  join(vendor, "address.ts"),
  // Keep the path fixed. An open page only runs scripts from paths it knew when it opened. The part after "?" may change.
  `// Written by build-openui.mjs.\nexport const SCRIPT_PATH = "/x/yassimba.genui/openui.js";\nexport const SCRIPT_VERSION = "${digest}";\n`,
);

const parser = await build({
  ...common,
  stdin: { contents: `export { createParser } from "@openuidev/lang-core";`, resolveDir: temporary },
  format: "esm",
  platform: "node",
  plugins: [withoutZod],
  banner: { js: `// @openuidev/lang-core ${OPENUI["lang-core"]}, MIT: see LICENSE. Made by build-openui.mjs.` },
});
await writeFile(join(vendor, "parser.js"), parser.outputFiles[0].text);
await writeFile(
  join(vendor, "parser.d.ts"),
  `// Written by build-openui.mjs.
type Problem = { readonly code: string; readonly component: string; readonly path: string; readonly message: string; readonly statementId?: string };
type Parsed = {
  readonly root: unknown;
  readonly rootExpression?: unknown;
  readonly meta: { readonly incomplete: boolean; readonly unresolved: readonly string[]; readonly errors: readonly Problem[] };
};
export declare function createParser(schema: object, root?: string): { parse(card: string): Parsed };
`,
);

const describe = join(temporary, "describe.mjs");
await writeFile(describe, `export { library } from "@openuidev/intelligent-ui-library";`);
const { library } = await import(pathToFileURL(describe).href);
const kept = library.extend({ components: { remove: LEFT_OUT } });
await writeFile(join(vendor, "schema.json"), `${JSON.stringify({ root: kept.root, schema: kept.toJSONSchema() }, null, 1)}\n`);

const licenses = new Map();
for (const input of [...Object.keys(page.metafile.inputs), ...Object.keys(parser.metafile.inputs)]) {
  const root = /^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(input)?.[1];
  if (!root || licenses.has(root)) continue;
  const folder = join(temporary, root);
  const { name, version, license } = JSON.parse(await readFile(join(folder, "package.json"), "utf8"));
  const file = (await readdir(folder)).find((entry) => /^licen[cs]e/i.test(entry));
  licenses.set(root, `${name} ${version} (${license})\n\n${file ? (await readFile(join(folder, file), "utf8")).trim() : ""}`.trim());
}
await writeFile(join(vendor, "LICENSE"), `${[...licenses.values()].sort().join("\n\n---\n\n")}\n`);
await rm(temporary, { recursive: true, force: true });
