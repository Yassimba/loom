import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, delimiter, dirname, join, resolve } from "node:path";
import { after, before, describe, it } from "node:test";
import { inspect } from "node:util";
import {
  type Ctx,
  BACKGROUND_CONTEXT as context,
  epochNow,
  idOf,
  type PiRoamPrincipal,
  sessionOf,
  ThingsList,
  type TypedPath,
  until,
  uuidv7,
  Workspace,
  type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import { makeWorkspace, OneThing, setRowFacts, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
  builtInPlugin,
  callAnswer,
  DESKTOP,
  ids,
  owner as machineOwner,
  type OpenedPage,
  openPage,
  PHONE,
  TEST_MODEL_PROVIDER,
  testHarness,
  testModelProvider,
} from "@earendil-works/pi-roam/v1/testing";
import { NodeExecutionEnv } from "@earendil-works/pi-roam/v1/worker";
import { type ExpandAt, MentionExpanders } from "@earendil-works/pi-roam/v1/worker/mentions";
import { BeadMention } from "../mention.ts";
import { findProgram } from "../src/program.ts";
import { REACT_FLOW } from "./react-flow.ts";

const program = findProgram(
  (process.env.PATH ?? "")
    .split(delimiter)
    .filter((it) => !it.includes(".agent-bin"))
    .join(delimiter),
);
const root = resolve(import.meta.dirname, "../../..");
const PACKAGES = ["@dagrejs", ...REACT_FLOW].map((name) => `node_modules/${name}`);

describe("the beads of a project", { skip: program === undefined && "br is not installed", timeout: 360_000 }, () => {
  // Roam builds no plugin whose folder holds the running Roam, as this repo's node_modules does: test a copy.
  const loom = mkdtempSync(join(tmpdir(), "beads-plugin-"));
  const home = realpathSync(mkdtempSync(join(tmpdir(), "beads-home-")));
  const app = join(home, "app");
  const ownBr = join(home, ".local/bin", basename(program ?? "br"));
  const { HOME, USERPROFILE, SHELL, APPDATA, LOCALAPPDATA } = process.env;
  let page: OpenedPage;
  let inApp: WorkspaceId;

  const br = (...args: string[]) => JSON.parse(execFileSync(ownBr, [...args, "--json"], { cwd: app, encoding: "utf8" }));
  const asServer = <T>(act: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) => page.server.host.root(act, context);
  const run = (expression: string) => page.browser.call("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  const sees = (words: string) => page.browser.wait(`document.body.innerText.includes(${JSON.stringify(words)})`);
  const found = (kind: string, words: string) =>
    `[...document.querySelectorAll(${JSON.stringify(kind)})].find((it) => it.innerText.trim() === ${JSON.stringify(words)} || it.getAttribute("aria-label") === ${JSON.stringify(words)})`;
  const click = async (kind: string, words: string) => {
    await page.browser.wait(found(kind, words));
    await run(`${found(kind, words)}.click()`);
  };
  const open = async (title: string) => {
    const line = `[...document.querySelectorAll("[data-bead] button[aria-expanded]")].find((it) => it.innerText.includes(${JSON.stringify(title)}))`;
    await page.browser.wait(line);
    await run(`${line}.click()`);
    await page.browser.wait(`${line}.getAttribute("aria-expanded") === "true"`);
  };
  const type = async (field: string, text: string) => {
    await page.browser.wait(`document.querySelector(${JSON.stringify(field)})`);
    await run(`document.querySelector(${JSON.stringify(field)}).focus()`);
    await page.browser.call("Input.insertText", { text });
  };
  const key = async (name: string, code: number, at?: string) => {
    if (at !== undefined) await run(`${at}.focus()`);
    const text = name === "Enter" ? "\r" : undefined;
    await page.browser.call("Input.dispatchKeyEvent", { type: "keyDown", key: name, code: name, windowsVirtualKeyCode: code, ...(text && { text }) });
    await page.browser.call("Input.dispatchKeyEvent", { type: "keyUp", key: name, code: name, windowsVirtualKeyCode: code });
  };
  const edit = async () => {
    await click("[data-open] button", "More");
    await click('[role="menuitem"]', "Edit");
  };
  const inGroup = (group: string, title: string) =>
    page.browser.wait(
      `[...document.querySelectorAll("section")].some((it) => it.querySelector("h2")?.innerText.startsWith(${JSON.stringify(group)}) && it.innerText.includes(${JSON.stringify(title)}))`,
    );
  const command = async (words: string) => {
    const key = { key: "k", code: "KeyK", windowsVirtualKeyCode: 75, modifiers: process.platform === "darwin" ? 4 : 2 };
    const choice = `[...document.querySelectorAll('[role="dialog"] button, [role="option"]')].find((it) => it.textContent.includes(${JSON.stringify(words)}))`;
    await sees("Archive");
    const isOpen = async () => ((await run(`!!document.querySelector('[role="dialog"] input')`)) as { result: { value: boolean } }).result.value;
    for (let tries = 0; tries < 20 && !(await isOpen()); tries++) {
      for (const type of ["keyDown", "keyUp"]) await page.browser.call("Input.dispatchKeyEvent", { type, ...key });
      await new Promise((next) => setTimeout(next, 1_000));
    }
    await page.browser.wait(`document.querySelector('[role="dialog"] input')`);
    await run(`document.querySelector('[role="dialog"] input').focus()`);
    await page.browser.call("Input.insertText", { text: words });
    await page.browser.wait(choice);
    await run(`${choice}.click()`);
  };
  const shot = async (name: string) => {
    if (process.env.BEADS_SHOTS) await page.browser.screenshot(join(process.env.BEADS_SHOTS, `${name}.png`));
  };

  const fit = (size: { width: number; height: number }, mobile: boolean) =>
    page.browser.call("Emulation.setDeviceMetricsOverride", { width: size.width, height: size.height, deviceScaleFactor: mobile ? 2 : 1, mobile });

  before(
    async () => {
      for (const path of ["hosts/proxy.ts", "extensions/beads", "extensions/genui", "extensions/whiteboard", ...PACKAGES])
        cpSync(join(root, path), join(loom, path), { recursive: true });
      const pf = join(loom, "extensions/beads/src/program.ts"); const { readFileSync } = await import("node:fs");
      writeFileSync(pf, readFileSync(pf, "utf8").replace("  return [...path.split(delimiter)", "  if (existsSync(join(homedir(), 'nobr'))) return undefined;\n  return [...path.split(delimiter)").replace("https://github.com/Dicklesworthstone/beads_rust/releases/download", "https://127.0.0.1:9/nope").replace("export const canInstall = () =>", "export const canInstall = () => !existsSync(join(homedir(), 'unsupported')) &&").replace("import { accessSync,", "import { existsSync, accessSync,"));
      writeFileSync(
        join(loom, "package.json"),
        JSON.stringify({ type: "module", workspaces: ["extensions/beads"], chord: { plugins: ["extensions/beads", "extensions/genui"] } }),
      );
      mkdirSync(app, { recursive: true });
      mkdirSync(dirname(ownBr), { recursive: true });
      writeFileSync(join(home, ".profile"), "");
      Object.assign(process.env, { HOME: home, USERPROFILE: home, SHELL: "/bin/sh" });
      if (process.platform === "win32") {
        Object.assign(process.env, { APPDATA: join(home, "AppData/Roaming"), LOCALAPPDATA: join(home, "AppData/Local") });
        for (const name of ["Roaming", "Local"]) mkdirSync(join(home, "AppData", name), { recursive: true });
      }
      writeFileSync(join(home, "nobr"), "");
      page = await openPage({ plugins: [loom, TEST_MODEL_PROVIDER], as: machineOwner, viewport: DESKTOP }, context);
      await asServer(async (ctx) => {
        const things = await ctx.get(Things, {});
        const by = { kind: "person", person: page.as.person } as const;
        const made = await makeWorkspace(things, Project, { workspace: await things.pi({}, ctx), name: "App", input: { folder: app as TypedPath }, by }, ctx);
        inApp = made.workspace;
      });
      await page.open("/?app=pi.coding.app");
      await command("Open Beads");
    },
    { timeout: 180_000 },
  );

  after(async () => {
    await page?.close(context);
    for (const [name, value] of Object.entries({ HOME, USERPROFILE, SHELL, APPDATA, LOCALAPPDATA })) if (value !== undefined) process.env[name] = value;
    for (const dir of [loom, home]) rmSync(dir, { recursive: true, force: true });
  });

  it("captures", async () => {
    const at = async (w: number, h: number, name: string, mobile = false) => { await fit({ width: w, height: h }, mobile); await new Promise((r) => setTimeout(r, 700)); await shot(name); };
    const both = async (name: string) => { await at(1440, 900, name); await at(390, 844, `${name}-390`, true); await fit({ width: 1440, height: 900 }, false); };
    const step = async (name: string, act: () => Promise<unknown>) => { try { await act(); } catch (e) { console.log("FAILED STEP", name, String(e).slice(0, 200)); await shot(`F-${name}`); } };
    const pane = async (name: string, words: string) => { await click('button', "Open tab").catch(() => undefined); await sees(words); await at(1440, 900, name); };
    const url = ((await run("location.href")) as any).result.value as string;
    const chat = await asServer(async (ctx) => { const things = await ctx.get(Things, {}); return (await makeWorkspace(things, SessionWorkspace, { workspace: inApp, name: "Fix the login redirect", input: {}, by: { kind: "person", person: page.as.person } as const }, ctx)).workspace; });
    const js = async (e: string) => ((await run(e)) as any).result.value;
    await step("fail", async () => { await sees("Beads needs br"); await click("button", "Install"); await page.browser.wait(`document.querySelector("[role=alert]")?.innerText`); await at(1440, 900, "Q-fail"); await at(390, 844, "Q-fail-390", true); await fit({ width: 1440, height: 900 }, false); });
    cpSync(realpathSync(program as string), ownBr); rmSync(join(home, "nobr"));
    await asServer(async (ctx) => { const things = await ctx.get(Things, {}); const by = { kind: "person", person: page.as.person } as const; for (const name of ["Website", "Payment service for the European stores", "Notes"]) { const folder = join(home, name.toLowerCase().replaceAll(" ", "-")); mkdirSync(folder); await makeWorkspace(things, Project, { workspace: await things.pi({}, ctx), name, input: { folder: folder as TypedPath }, by }, ctx); } });
    await step("many", async () => { await sees("Set up"); await sees("European stores"); await both("E-many"); });
    execFileSync(ownBr, ["init"], { cwd: join(home, "website") });
    await step("light", async () => { await run(`document.documentElement.dataset.colorScheme = "light"`); await page.browser.call("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 }); await at(390, 844, "Q-light-390", true); console.log("TOUCH", await js(`JSON.stringify([...document.querySelectorAll("[class*=empty] button, header button, header [role=combobox], header [role=radio], header input")].map((it) => [it.innerText || it.getAttribute("aria-label") || it.tagName, Math.round(it.getBoundingClientRect().width), Math.round(it.getBoundingClientRect().height)]))`)); await page.browser.call("Emulation.setTouchEmulationEnabled", { enabled: false }); await run(`delete document.documentElement.dataset.colorScheme`); await fit({ width: 1440, height: 900 }, false); });
    await step("pane", async () => { await click("a, button", "App"); await click("a", "Fix the login redirect"); await page.browser.wait(`document.querySelector("[data-composer-footer]")`); await command("Show beads beside"); await sees("Add a .beads folder"); console.log("H", JSON.stringify(((await run(`(() => { const o = []; let e = document.querySelector("[class*=empty-state-module_root]"); for (let i = 0; i < 6 && e; i++, e = e.parentElement) o.push([e.className.toString().slice(0,60), e.clientHeight, getComputedStyle(e).display, getComputedStyle(e).height]); return o; })()`)) as any).result.value)); await run(`document.querySelector("[class*=empty-state-module_title]").textContent = "Start a chat in a project to see its beads"`); await at(1440, 900, "Q-pane-long"); await at(1440, 420, "E-pane-short"); });
  });
});
