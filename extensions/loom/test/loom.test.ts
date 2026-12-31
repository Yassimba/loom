import assert from "node:assert/strict";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, PI_WORKSPACE, type PluginName, sessionOf, ThingsList, until } from "@earendil-works/pi-roam/v1";
import { McpServerKind } from "@earendil-works/pi-roam/v1/mcp";
import { makeWorkspace, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { DESKTOP, owner as machineOwner, type OpenedPage, openPage, TEST_MODEL_PROVIDER, within } from "@earendil-works/pi-roam/v1/testing";
import { CODEMIRROR } from "../../code-view/test/codemirror.ts";
import { REACT_FLOW } from "../../whiteboard/test/react-flow.ts";
import { COMMUNITY, temporaryHome } from "./home.ts";

const root = resolve(import.meta.dirname, "../../..");
const { chord } = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { chord: { plugins: string[] } };
// Roam builds no plugin whose folder holds the running Roam, as this repo's node_modules does: test a copy.
const loom = mkdtempSync(join(tmpdir(), "loom-all-"));
const TUI = ["tui/src/roam/autocompact-kind.ts"];
const PACKAGES = [
  "@dagrejs",
  "@gotgenes/pi-anthropic-auth",
  "cron-parser",
  "diff",
  "luxon",
  "openworkflow",
  "pi-web-access",
  "thinking-orbs",
  "vscode-jsonrpc",
  ...CODEMIRROR,
  ...REACT_FLOW,
].map((name) => `node_modules/${name}`);
for (const path of ["package.json", "agents", "hosts", "skills/cleanup", "skills/i-have-adhd", ...TUI, ...PACKAGES, ...chord.plugins])
  cpSync(join(root, path), join(loom, path), { recursive: true });

const node = Number(process.versions.node.split(".")[0]);
describe("all of Loom", { skip: node < 26 && "Roam's session workers need Node 26" }, () => {
  let page: OpenedPage;
  const { home, remove } = temporaryHome();

  before(async () => {
    page = await openPage({ plugins: [loom, TEST_MODEL_PROVIDER], as: machineOwner, viewport: DESKTOP }, context);
  });

  after(async () => {
    await page?.close(context);
    remove();
    rmSync(loom, { recursive: true, force: true });
  });

  it("puts skills, agent prompts and web search in place", async () => {
    const linked = (path: string) => existsSync(join(home, ".config/pi", path));
    await page.server.host.root(async (ctx) => {
      const things = await ctx.get(ThingsList, { workspace: PI_WORKSPACE, kind: McpServerKind.name, from: "here" });
      const { rows } = await until(things.list, ({ rows }) => rows.length > 0, within("the web search server", ctx));
      assert.deepEqual(
        rows.map(({ name }) => name),
        ["web"],
      );
    }, context);
    assert.ok(linked("skills/loom/cleanup/SKILL.md"));
    assert.ok(linked("loom-web-access.js"));
  });

  it("installs Threads", async () => {
    const { plugins } = (await page.server.host.registry(ServerRuntime, context)).value;
    const missing = () => Object.keys(COMMUNITY).filter((name) => plugins.rows().byName(name as PluginName) === undefined);
    for (let tries = 0; tries < 150 && missing().length > 0; tries++) await new Promise((done) => setTimeout(done, 200));
    assert.deepEqual(missing(), []);
  });

  it("shows every part on a session's page", async () => {
    const { server, browser } = page;
    const session = await server.host.root(async (ctx) => {
      const things = await ctx.get(Things, {});
      const by = { kind: "person", person: page.as.person } as const;
      const workspace = await things.pi({}, ctx);
      return sessionOf((await makeWorkspace(things, SessionWorkspace, { workspace, name: "Launch", input: {}, by }, ctx)).workspace);
    }, context);
    await page.open(`/at/w/${session}?app=pi.coding.app`);
    await browser.wait(`document.querySelector('[data-composer-footer] [aria-label="Add projects or folders"]')`);
    const key = { key: "k", code: "KeyK", windowsVirtualKeyCode: 75, modifiers: process.platform === "darwin" ? 4 : 2 };
    for (const type of ["keyDown", "keyUp"]) await browser.call("Input.dispatchKeyEvent", { type, ...key });
    for (const [typed, command] of [
      ["split chat", "Split chat right"],
      ["autocompact", "Set auto-compact budget"],
    ]) {
      await browser.wait(`document.querySelector('[role="dialog"] input')`);
      await browser.call("Runtime.evaluate", {
        expression: `(() => { const field = document.querySelector('[role="dialog"] input'); field.focus(); field.select(); })()`,
      });
      await browser.call("Input.insertText", { text: typed });
      await browser.wait(`document.querySelector('[role="dialog"]').textContent.includes(${JSON.stringify(command)})`);
    }
    assert.deepEqual(server.errors, []);
    assert.deepEqual(browser.errors, []);
  });
});
