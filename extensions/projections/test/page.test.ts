import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, sessionOf, type TypedPath } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { callAnswer, DESKTOP, ids, type OpenedPage, openPage, owner, TEST_MODEL_PROVIDER, testModelProvider } from "@earendil-works/pi-roam/v1/testing";
import { DRAW_TOOL } from "../../genui/own.ts";
import { temporaryHome } from "../../loom/test/home.ts";

const root = resolve(import.meta.dirname, "../../..");
const node = Number(process.versions.node.split(".")[0]);
const PLUGINS = ["genui", "projections"].map((name) => `extensions/${name}`);
const CARD = `$picked = ""
$item = ""
root = Col([ProjectionList($picked), $picked ? Projection($picked, null, null, $item) : null, $item ? ProjectionTabs("HEAD") : null, Text("Picked: " + $item)])`;

describe("a drawing in Pi Roam", { skip: (node < 26 && "Roam's session workers need Node 26") || process.platform === "win32" }, () => {
  // Test a copy, because Pi Roam can't build a plugin from a folder that holds Pi Roam itself, here in node_modules.
  const loom = mkdtempSync(join(tmpdir(), "projections-page-"));
  const { home, remove } = temporaryHome();
  const { PATH } = process.env;
  let page: OpenedPage;

  before(async () => {
    for (const path of [...PLUGINS, "extensions/whiteboard/use-dark.ts"]) cpSync(join(root, path), join(loom, path), { recursive: true });
    writeFileSync(join(loom, "package.json"), JSON.stringify({ type: "module", chord: { plugins: PLUGINS } }));
    const bin = join(home, "bin");
    mkdirSync(bin);
    symlinkSync(join(import.meta.dirname, "program.mjs"), join(bin, "projections"));
    process.env.PATH = `${bin}:${PATH}`;
    page = await openPage({ plugins: [loom, TEST_MODEL_PROVIDER], as: owner, viewport: DESKTOP }, context);
  });
  after(async () => {
    await page?.close(context);
    process.env.PATH = PATH;
    remove();
    rmSync(loom, { recursive: true, force: true });
  });

  it("follows a click from the card's list to the drawing and the pane", async () => {
    const { browser, server } = page;
    const app = join(home, "app");
    mkdirSync(app);
    execFileSync("git", ["init", "-q"], { cwd: app });
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-qm", "one", "--allow-empty"], { cwd: app });
    writeFileSync(join(app, "a.txt"), "1");
    const by = { kind: "person", person: page.as.person } as const;
    const pi = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
    const provider = await testModelProvider(server, { workspace: pi, by, script: [callAnswer(DRAW_TOOL, { card: CARD }), "Pick one."] }, context);
    const session = await server.host.root(async (ctx) => {
      const things = await ctx.get(Things, {});
      const project = await makeWorkspace(things, Project, { workspace: pi, name: "App", input: { folder: app as TypedPath }, by }, ctx);
      const input = { model: { provider, model: ids.model("faux-1"), thinking: "off" as const } };
      return sessionOf((await makeWorkspace(things, SessionWorkspace, { workspace: project.workspace, name: "Chat", input, by }, ctx)).workspace);
    }, context);
    await page.open(`/at/w/${session}?app=pi.coding.app`);
    await browser.type("[data-composer-field] [contenteditable]", "Draw it");
    await browser.enter();

    const card = "[data-projections-card]:not(:has([data-projections-tab]))";
    const ready = `document.querySelector('${card} iframe[data-projections-frame="ready"]')`;
    await browser.wait(`document.querySelector('[data-projections-id="packages"]')`);
    await browser.click('[data-projections-id="packages"]');
    await browser.wait(ready);
    // A click reaches a frame only once the browser has painted it.
    await browser.evaluate("new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))");
    await browser.click(`${card} iframe`);
    await browser.wait(`document.querySelector("[data-genui-card]").textContent.includes("Picked: shop")`);
    await browser.wait(`document.querySelector("${card}[data-open]")`);

    const [tabs, pane] = ["[data-projections-card]:has([data-projections-tab])", "[data-projections-pane]"];
    const isOpen = (place: string, id: string) => `document.querySelector('${place} [data-projections-tab="${id}"][data-active]')`;
    await browser.wait(isOpen(tabs, "jobs")); // the first that changed
    assert.equal(await browser.evaluate(`document.querySelector('${tabs} [data-projections-tab="jobs"]').textContent`), "Jobs+3~1");
    await browser.wait(`document.querySelector('${tabs} iframe[data-projections-frame="ready"]')`);
    await browser.click(`${tabs} [data-projections-tab="packages"]`);
    await browser.wait(isOpen(tabs, "packages"));

    // The chat stays at its end, so the mouse can't reach the first card for long enough.
    const press = (selector: string) => browser.evaluate(`document.querySelector('${selector}').click()`);
    await press('[data-projections-id="database"]');
    await browser.wait(`document.querySelector("[data-projections-run]")`);
    assert.equal(await browser.evaluate(`document.querySelector("${card} iframe") === null`), true, "it runs nothing by itself");
    await press("[data-projections-run]");
    await browser.wait(ready);

    await press(`${card} header button`);
    // It is the page that someone allowed just now, so the pane doesn't ask again.
    await browser.wait(isOpen(pane, "database"));
    await browser.wait(`document.querySelector('[data-projections-pane] iframe[data-projections-frame="ready"]')`);
    assert.deepEqual(server.errors, []);
    assert.deepEqual(browser.errors, []);
  });
});
