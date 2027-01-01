#!/usr/bin/env node
// Stands in for Projections, which is a download of 60 MB. Its page answers as the real ones do.
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";

const args = process.argv.slice(2);
const option = (name) => args.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const stop = (text) => {
  console.error(`projections: warning: .projections is laid out in an old way\nprojections: ${text}`);
  process.exit(1);
};
if (process.env.PROJECTIONS_LOG) appendFileSync(process.env.PROJECTIONS_LOG, `${args.join(" ")}\n`);
const drawings = {
  projections: [{ id: "database", title: "Database", source: "defined", requiresTrust: true, definition: { description: "Tables" } }],
  builtIns: [
    { id: "packages", title: "Packages" },
    { id: "jobs", title: "Jobs" },
    { id: "api", title: "API", needs: [{ kind: "install", message: "Install TypeScript" }] },
  ],
  invalid: [{ id: null, path: ".github/projections/x/projection.json", diagnostics: [{ message: "id is missing" }] }],
};
const page = (title) => `<!doctype html><title>${title}</title><body style="margin:0"><button style="width:100vw;height:100vh">shop</button><script>
const say = (message) => parent.postMessage({ protocol: "projections-embed", version: 1, ...message }, "*");
addEventListener("message", ({ data }) => {
  if (data.type === "hello") say({ type: "ready", projection: { title: "${title}" } });
  if (data.type === "theme") document.body.style.background = data.colors.background;
});
document.querySelector("button").onclick = () => {
  say({ type: "selection", label: "shop" });
  document.body.append(Object.assign(document.createElement("aside"), { className: "ph-detail-card" }));
};
</script>`;

if (args[0] === "--version") console.log(`projections version ${process.env.PROJECTIONS_VERSION ?? "0.15.0"}`);
else if (args[0] === "list") {
  console.log(JSON.stringify(drawings));
  process.exitCode = 1; // because of the invalid one
} else {
  const id = option("projection");
  const known = [...drawings.projections, ...drawings.builtIns].find((each) => each.id === id);
  if (!known) stop(`no projection ${id}`);
  if (known.requiresTrust && !args.includes("--trust")) stop(`${id} runs code from this repository; pass --trust to allow it`);
  const html = option("html");
  if (html) writeFileSync(html, page(known.title), { flag: "wx" });
  if (args.includes("--json")) {
    // Only a.txt is in the drawing.
    const digest = readFileSync("a.txt", "utf8");
    const changes = (id === "packages" ? [] : ["added", "added", "added", "modified"]).map((status) => ({ status }));
    console.log(JSON.stringify(args[0] === "compare" ? { before: { digest: "0" }, after: { digest }, comparison: { changes } } : { digest }));
  } else console.log(`${known.title}: ${args.filter((arg) => !arg.startsWith("--")).join(" ")}`);
}
