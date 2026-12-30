// All of Loom's plugins in one Pi Roam, as people install them: a part may work alone and still break beside another.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, PI_WORKSPACE, type PluginName, sessionOf, ThingsList, until } from "@earendil-works/pi-roam/v1";
import { McpServerKind } from "@earendil-works/pi-roam/v1/mcp";
import { makeWorkspace, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { DESKTOP, owner as machineOwner, type OpenedPage, openPage, TEST_MODEL_PROVIDER, within } from "@earendil-works/pi-roam/v1/testing";

const root = resolve(import.meta.dirname, "../../..");
const { chord } = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { chord: { plugins: string[] } };
// Roam builds no plugin whose folder holds the running Roam, as this repo's node_modules does: test a copy.
const loom = mkdtempSync(join(tmpdir(), "loom-all-"));
const TUI = ["tui/src/roam/autocompact-kind.ts"];
const D3 = ["color", "dispatch", "drag", "ease", "interpolate", "selection", "timer", "transition", "zoom"].map((name) => `d3-${name}`);
const FLOW = ["@dagrejs", "@xyflow", "classcat", "react-compiler-runtime", "zustand", ...D3];
const PACKAGES = ["@gotgenes/pi-anthropic-auth", "cron-parser", "luxon", "openworkflow", "pi-web-access", ...FLOW].map((name) => `node_modules/${name}`);
for (const path of ["package.json", "agents", "hosts", "skills/cleanup", ...TUI, ...PACKAGES, ...chord.plugins])
  cpSync(join(root, path), join(loom, path), { recursive: true });

const COMMUNITY = { "dbachelder.threads": "dbachelder/pi-roam-threads", "aisroilov.pager": "IsroilovA/pi-roam-pager" };

/** Has git in `home` fetch stand-ins for the plugins of others, so that no test needs the network. */
function standInForCommunity(home: string) {
  for (const [name, path] of Object.entries(COMMUNITY)) {
    const repository = join(home, "github", path);
    mkdirSync(repository, { recursive: true });
    writeFileSync(join(repository, "plugin.json"), JSON.stringify({ name, version: "1.0.0", title: name, description: "A stand-in." }));
    writeFileSync(join(repository, "server.ts"), 'import { defineFacet } from "@earendil-works/pi-roam/v1";\nexport default defineFacet(() => {});\n');
    const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd: repository });
    git("init", "-q");
    git("add", ".");
    git("commit", "-qm", name);
  }
  writeFileSync(join(home, ".gitconfig"), `[url "file://${home}/github/"]\n  insteadOf = https://github.com/\n[protocol "file"]\n  allow = always\n`);
}

const node = Number(process.versions.node.split(".")[0]);
describe("all of Loom", { skip: node < 26 && "Roam's session workers need Node 26" }, () => {
  let page: OpenedPage;
  const { HOME } = process.env;
  const home = mkdtempSync(join(tmpdir(), "loom-all-home-"));

  before(async () => {
    // Loom links its skills into the home folder: never the one of whoever runs this.
    process.env.HOME = process.env.USERPROFILE = home;
    standInForCommunity(home);
    page = await openPage({ plugins: [loom, TEST_MODEL_PROVIDER], as: machineOwner, viewport: DESKTOP }, context);
  });

  after(async () => {
    await page?.close(context);
    if (HOME) process.env.HOME = HOME;
    for (const dir of [loom, home]) rmSync(dir, { recursive: true, force: true });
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

  it("installs Threads and Pager", async () => {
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
