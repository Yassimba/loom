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
import { DRAW_TOOL } from "../../genui/own.ts";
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
    await page.browser.wait(`!${found("a", "Beads")}`);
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
      for (const path of ["extensions/beads", "extensions/genui", "extensions/whiteboard", ...PACKAGES])
        cpSync(join(root, path), join(loom, path), { recursive: true });
      writeFileSync(
        join(loom, "package.json"),
        JSON.stringify({ type: "module", workspaces: ["extensions/beads"], chord: { plugins: ["extensions/beads", "extensions/genui"] } }),
      );
      mkdirSync(app, { recursive: true });
      mkdirSync(dirname(ownBr), { recursive: true });
      cpSync(realpathSync(program as string), ownBr);
      writeFileSync(join(home, ".profile"), "");
      Object.assign(process.env, { HOME: home, USERPROFILE: home, SHELL: "/bin/sh" });
      if (process.platform === "win32") {
        Object.assign(process.env, { APPDATA: join(home, "AppData/Roaming"), LOCALAPPDATA: join(home, "AppData/Local") });
        for (const name of ["Roaming", "Local"]) mkdirSync(join(home, "AppData", name), { recursive: true });
      }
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

  it("sets up a project that has none", async () => {
    await sees("Set up beads");
    await shot("set-up");
    await click("button", "Set up beads");
    await sees("No beads yet");
    assert.deepEqual(br("list").issues, []);
  });

  it("adds a bead, and shows one that a terminal added", async () => {
    await click("button", "New bead");
    await type("form input", "Show the time of the last sync");
    await type("form textarea", "Below the **map**.");
    const ready = `document.activeElement?.matches('[role="option"][data-highlighted]')`;
    const typeOf = `document.querySelector('form [role="combobox"][aria-label="Type"]')`;
    await key("Enter", 13, typeOf);
    await page.browser.wait(ready);
    await shot("new");
    await key("Escape", 27);
    await page.browser.wait(`${typeOf}?.getAttribute("aria-expanded") === "false" && document.querySelector("form input").value.startsWith("Show")`);
    await key("Enter", 13, typeOf);
    await page.browser.wait(ready);
    await key("ArrowDown", 40);
    await page.browser.wait(`${ready} && document.activeElement.textContent.includes("bug")`);
    await key("Enter", 13);
    await page.browser.wait(`${typeOf}.innerText.includes("bug")`);
    await click("button", "Add");
    await inGroup("Ready", "Show the time of the last sync");
    const { id } = br("create", "--title=Load the map in parts", "--priority=1", "--type=feature");
    const first = br("list").issues.find((it: { title: string }) => it.title.startsWith("Show"));
    assert.equal(first.issue_type, "bug");
    br("dep", "add", first.id, id);
    br("create", "--title=Which colour is the legend?", "--labels=human");
    await inGroup("Ready", "Load the map in parts");
    await inGroup("Needs you", "Which colour is the legend?");
    await click("button", "Blocked 1");
    await sees("Show the time of the last sync");
    await shot("list");
  });

  it("gives a question back to the agents with its answer", async () => {
    await open("Which colour is the legend?");
    await type("[data-open] textarea", "Blue");
    await shot("answer");
    await click("button", "Answer");
    await inGroup("Ready", "Which colour is the legend?");
    const { id } = br("list").issues.find((it: { title: string }) => it.title.startsWith("Which"));
    const [bead] = br("show", id);
    assert.deepEqual([bead.labels ?? [], bead.comments[0].text], [[], "Blue"]);
    assert.notEqual(bead.comments[0].author, "");
  });

  it("cuts long text and folds the comments", async () => {
    const long = Array.from({ length: 30 }, (_, line) => `Line ${line}`).join("\n\n");
    const { id } = br("create", "--title=A long story", `--description=${long}`);
    br("comments", "add", id, "The first comment");
    await open("A long story");
    const button = (words: string) => found("[data-open] button", words);
    const height = async () => ((await run(`document.querySelector("[data-open]").offsetHeight`)) as { result: { value: number } }).result.value;
    await page.browser.wait(button("Show more"));
    await page.browser.wait(`${button("Comments 1")} && !document.querySelector("[data-open]").innerText.includes("The first comment")`);
    await shot("long");
    const cut = await height();
    assert.ok(cut < 400, `${cut}`);
    await click("[data-open] button", "Show more");
    await page.browser.wait(button("Show less"));
    assert.ok((await height()) > 2 * cut);
    await click("[data-open] button", "Show less");
    await click("[data-open] button", "Comments 1");
    await sees("The first comment");
    await open("Which colour is the legend?");
    br("close", id);
  });

  it("does not write over what somebody else wrote", async () => {
    await edit();
    const { id } = br("list").issues.find((it: { title: string }) => it.title.startsWith("Which"));
    br("update", id, "--description=From the terminal");
    await type("form input", " Really?");
    await new Promise((next) => setTimeout(next, 5_000));
    await click("button", "Save");
    await sees("Somebody changed this bead");
    assert.equal(br("show", id)[0].description, "From the terminal");
    await click("button", "Cancel");
    await sees("From the terminal");
    await edit();
    await run(`document.querySelector("form textarea").focus(), document.activeElement.select()`);
    await page.browser.call("Input.insertText", { text: "Short" });
    await click("button", "Save");
    await page.browser.wait(`!document.querySelector("form input") && document.querySelector("[data-open]").innerText.includes("Short")`);
    assert.equal(br("show", id)[0].description, "Short");
  });

  it("starts a chat that has the bead, and follows it", async () => {
    await run(
      `[...document.querySelectorAll("[data-bead]")].find((it) => it.innerText.includes("Load the map")).querySelector("button[title='Start in a new chat']").click()`,
    );
    await page.browser.wait(`document.querySelector("[data-chat-bead]")`);
    await sees("Work on");
    await shot("chat");
    const bead = br("list").issues.find((it: { title: string }) => it.title.startsWith("Load"));
    assert.equal(bead.status, "in_progress");
    assert.match(bead.assignee, /^pi-[0-9a-f-]{36}$/);
    await run(`document.querySelector("[data-chat-bead]").click()`);
    // This Pi has no model, so the chat fails.
    await inGroup("Needs you", "Load the map in parts");
    await shot("pane");
    const others = br("list")
      .issues.filter((it: { id: string; status: string }) => it.id !== bead.id && it.status === "open")
      .slice(0, 2);
    assert.equal(others.length, 2);
    for (const { id } of others) br("update", id, `--add-label=${bead.assignee}`);
    await page.browser.wait(`document.querySelector("[data-chat-bead]").innerText.includes("+2")`);
    assert.equal(((await run(`document.querySelectorAll("[data-chat-bead]").length`)) as { result: { value: number } }).result.value, 1);
    await shot("chip-many");
    const first = (id: string) => `(document.querySelector("[data-chat-bead]").getBoundingClientRect().${id})`;
    const row = `document.querySelector("[data-composer-footer]").getBoundingClientRect()`;
    br("update", bead.id, "--title=Load the map in parts, and keep every part that was seen for as long as the phone has room");
    await page.browser.wait(`document.querySelector("[data-chat-bead]").innerText.includes("as long as")`);
    await shot("chip-long");
    assert.equal(((await run(`${row}.height < 40 && ${first("right")} <= ${row}.right`)) as { result: { value: boolean } }).result.value, true);
    await fit(PHONE, true);
    await click("a, button", "Chat").catch(() => undefined);
    await new Promise((next) => setTimeout(next, 500));
    await shot("chip-phone");
    await fit(DESKTOP, false);
    br("update", bead.id, "--title=Load the map in parts");
    for (const { id } of others) br("update", id, `--remove-label=${bead.assignee}`);
    await page.browser.wait(`!document.querySelector("[data-chat-bead]").innerText.includes("+")`);
    await click("[data-open] button", "More");
    await click('[role="menuitem"]', "Close");
    await page.browser.wait(`!document.querySelector("[data-chat-bead]")`);
    assert.equal(br("show", bead.id)[0].status, "closed");
    await inGroup("Ready", "Show the time of the last sync");
  });

  it("tells an agent its name in br, only where there are beads", async () => {
    const machine = await asServer(async (ctx) => (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value as MachineId);
    const told = async (folder: string) => {
      const plugins = [join(loom, "extensions/beads"), builtInPlugin("environments")];
      const harness = await testHarness(page.server, { plugins, location: { machine, folder: folder as TypedPath } as Location }, context);
      try {
        await harness.ask("Hello", context);
        return { said: harness.sections().get("beads"), session: harness.session };
      } finally {
        await harness.close(context);
      }
    };
    const { said, session } = await told(app);
    assert.ok(said?.includes(`--actor pi-${session}\``), said);
    assert.equal((await told(dirname(ownBr))).said, undefined);
    if (findProgram(process.env.PATH ?? "") === ownBr) {
      renameSync(ownBr, `${ownBr}.away`);
      try {
        assert.match((await told(app)).said ?? "", /open Beads in Pi and select Install/);
      } finally {
        renameSync(`${ownBr}.away`, ownBr);
      }
    }
  });

  it("gives an agent the text of a bead that a message names", async () => {
    const machine = await asServer(async (ctx) => (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value as MachineId);
    const plugins = [join(loom, "extensions/beads"), builtInPlugin("environments"), builtInPlugin("mentions")];
    const location = { machine, folder: app as TypedPath } as Location;
    const harness = await testHarness(page.server, { plugins, location }, context);
    try {
      const { id } = br("list").issues.find((it: { title: string }) => it.title.startsWith("Show"));
      const expanders = await until(await harness.host.registry(MentionExpanders, context), (all) => all.has(BeadMention.name), context);
      const env = new NodeExecutionEnv({ cwd: app });
      const at = { tools: async () => ({ location, env }) } as unknown as ExpandAt;
      const beads = expanders.get(BeadMention.name);
      assert.ok(beads);
      const expand = (bead: string) =>
        beads.value.worker.expand({ machine, folder: app, id: bead }, at, { bytes: 10_000, lines: 100, images: 0 }, context as never);
      const read = await expand(id);
      assert.match(JSON.stringify(read), /Below the \*\*map\*\*/);
      assert.equal((await expand("app-gone")).kind, "failed");
    } finally {
      await harness.close(context);
    }
  });

  it("finds beads with @", async () => {
    await run(`document.querySelector("[data-composer] [contenteditable], [contenteditable=true]").focus()`);
    await page.browser.call("Input.insertText", { text: "@last sync" });
    await page.browser.wait(`[...document.querySelectorAll("[role=option]")].some((it) => it.innerText.includes("Show the time of the last sync"))`);
    await shot("mention");
  });

  it("shows the beads as a map of what waits for what", async () => {
    const first = br("create", "--title=Choose the map").id;
    const second = br("create", "--title=Draw the map").id;
    const third = br("create", "--title=Print the map").id;
    br("dep", "add", second, first);
    br("dep", "add", third, second);
    const epic = br("create", "--title=All maps", "--type=epic").id;
    br("dep", "add", first, epic, "--type=parent-child");
    await page.open("/?app=pi.coding.app");
    await click("a", "Beads");
    await click("button", "Graph");
    const node = (id: string) => `document.querySelector('[data-beads-graph] [data-bead="${id}"]')`;
    await page.browser.wait(`${node(first)} && ${node(second)} && document.querySelectorAll(".react-flow__edge").length === 2`);
    const left = (id: string) => `${node(id)}.getBoundingClientRect().left`;
    await page.browser.wait(`${left(first)} < ${left(second)} && ${left(second)} < ${left(third)}`);
    assert.equal(((await run(`document.querySelectorAll("[data-beads-graph] [data-bead]").length`)) as { result: { value: number } }).result.value, 3);
    await shot("graph");
    await run(`${node(second)}.click()`);
    await page.browser.wait(`document.querySelector("[data-bead-panel]")?.innerText.includes("Draw the map")`);
    await page.browser.wait(`${node(second)}.getBoundingClientRect().right < document.querySelector("[data-bead-panel]").getBoundingClientRect().left`);
    await shot("graph-open");
    await run(`${node(second)}.focus(), ${node(second)}.click()`);
    await page.browser.wait(`!document.querySelector("[data-bead-panel]")`);
    await run(`${node(second)}.click()`);
    await page.browser.wait(`document.querySelector("[data-bead-panel] [aria-label=More]")`);
    await key("Escape", 27, `document.querySelector("[data-bead-panel] [aria-label=More]")`);
    await page.browser.wait(`!document.querySelector("[data-bead-panel]") && document.activeElement === ${node(second)}`);
  });

  it("starts, releases and closes a bead by dragging its card", async () => {
    await page.open("/?app=pi.coding.app");
    await click("a", "Beads");
    await page.browser.wait(`document.querySelector("[data-beads-graph]")`);
    await click("button", "Board");
    const { id } = br("list").issues.find((it: { title: string }) => it.title === "Choose the map");
    const card = `document.querySelector('[data-column] [data-bead="${id}"]')`;
    const isIn = (column: string) => page.browser.wait(`document.querySelector('[data-column="${column}"] [data-bead="${id}"]')`);
    const drag = (to: string, drops = true) =>
      run(`(async () => {
        const data = new DataTransfer();
        const tell = (at, type) => at.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data }));
        const card = ${card}, column = document.querySelector('[data-column="${to}"]');
        tell(card, "dragstart");
        await new Promise((next) => setTimeout(next, 100));
        tell(column, "dragover");
        await new Promise((next) => setTimeout(next, 100));
        ${drops ? `tell(column, "drop"); tell(card, "dragend");` : ""}
        return [...document.querySelectorAll("[data-drop]")].map((it) => it.dataset.column).join();
      })()`) as Promise<{ result: { value: string } }>;
    await isIn("ready");
    await type("[data-beads-search]", "nothing has this");
    await sees("No results");
    await click("button", "Clear the search");
    await isIn("ready");
    await shot("board");
    assert.equal((await drag("working", false)).result.value, "working,done");
    await shot("board-drag");
    await drag("working");
    await isIn("you");
    assert.match(br("show", id)[0].assignee, /^pi-/);
    await page.browser.wait(`document.querySelector("[data-column]")`);
    await drag("ready");
    await sees("Its chat may still be working on it.");
    await shot("board-release");
    await click("[data-bead-panel] button", "Release");
    await isIn("ready");
    await drag("done");
    await isIn("done");
    assert.equal(br("show", id)[0].status, "closed");
    await click("button", "List");
  });

  it("shows the chats on a bead, and takes those that are dropped on it", async () => {
    const { id } = br("create", "--title=Colour the map");
    const make = (name: string) =>
      asServer(async (ctx) => {
        const things = await ctx.get(Things, {});
        const by = { kind: "person", person: page.as.person } as const;
        const { workspace } = await makeWorkspace(things, SessionWorkspace, { workspace: inApp, name, input: {}, by }, ctx);
        return workspace;
      });
    const [paint, legend] = [await make("Paint the rivers"), await make("Legend check")];
    await click("button", "Board");
    const card = `document.querySelector('[data-column] [data-bead="${id}"]')`;
    const on = (session: string) => `${card}?.querySelector('[data-session="${session}"]')`;
    const drop = (session: string) =>
      run(`(async () => {
        const row = document.querySelector('[data-coding-row="${session}"]');
        const data = new DataTransfer();
        const tell = (at, type) => at.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data }));
        tell(row, "dragstart");
        tell(${card}.querySelector("button"), "dragover");
        const taken = ${card}.hasAttribute("data-taking");
        tell(${card}.querySelector("button"), "drop");
        return taken;
      })()`) as Promise<{ result: { value: boolean } }>;
    await page.browser.wait(card);
    await run(`document.querySelector('[aria-label="Show what is in App"]')?.click()`);
    await page.browser.wait(`document.querySelector('[data-coding-row="${paint}"]')`);
    assert.equal((await drop(paint)).result.value, true);
    await page.browser.wait(`${on(paint)}?.innerText.includes("Paint the rivers") && ${card}.closest("[data-column]").dataset.column === "working"`);
    assert.deepEqual([br("show", id)[0].status, br("show", id)[0].labels], ["in_progress", [`pi-${paint}`]]);
    br("update", id, `--add-label=pi-${legend}`);
    await page.browser.wait(`${on(legend)} && ${on(paint)}`);
    const act = (row: WorkspaceId, attention: "working" | "failed") =>
      asServer(async (ctx) => setRowFacts(await ctx.get(Things, {}), SessionWorkspace, { row, touchedAt: epochNow(), attention }, ctx));
    await act(paint, "working");
    await act(legend, "failed");
    await page.browser.wait(`${on(paint)}.dataset.state === "working" && ${on(legend)}.dataset.state === "failed"`);
    await shot("workers-board");
    await run(`${card}.querySelector("button").click()`);
    await page.browser.wait(`document.querySelector("[data-bead-panel] [data-session]")`);
    await shot("workers-open");
    await click("[data-bead-panel] button", "Take Legend check off this bead");
    await page.browser.wait(`!${on(legend)}`);
    assert.equal(br("show", id)[0].status, "in_progress");
    br("dep", "add", id, br("create", "--title=Buy paint").id);
    await click("[data-bead-panel] button", "Close the panel");
    await click("button", "List");
    await click("button", "Blocked 2");
    await page.browser.wait(`document.querySelector('[data-bead="${id}"] [data-session="${paint}"]')?.innerText.includes("Working")`);
    await shot("workers-list");
    await click("button", "Graph");
    await page.browser.wait(`document.querySelector('[data-beads-graph] [data-session="${paint}"]')`);
    await shot("workers-graph");
    await run(`document.querySelector('[data-beads-graph] [data-bead="${id}"]').click()`);
    await click("[data-bead-panel] button", "Take Paint the rivers off this bead");
    await page.browser.wait(`!document.querySelector('[data-beads-graph] [data-session="${paint}"]')`);
    assert.equal(br("show", id)[0].status, "open");
    await click("[data-bead-panel] button", "Close the panel");
    await click("button", "List");
  });

  it("shows chats without a bead, and links them or makes a bead for them", async () => {
    const make = (name: string, attention: "working" | "failed") =>
      asServer(async (ctx) => {
        const things = await ctx.get(Things, {});
        const by = { kind: "person", person: page.as.person } as const;
        const { workspace } = await makeWorkspace(things, SessionWorkspace, { workspace: inApp, name, input: {}, by }, ctx);
        await setRowFacts(things, SessionWorkspace, { row: workspace, touchedAt: epochNow(), attention }, ctx);
        return workspace;
      });
    const target = br("create", "--title=Measure the depth of the lake").id;
    const depth = await make("How do I measure lake depth?", "working");
    const roads = await make("Name the roads", "failed");
    const row = (session: string) => `document.querySelector('[data-loose-chat="${session}"]')`;
    await inGroup("Chats without a bead", "How do I measure lake depth?");
    await inGroup("Needs you", "Name the roads");
    await page.browser.wait(`${found("a", "Beads")} || document.querySelector('a [title$="need you"], a [title$="needs you"]')`);
    await shot("chats-list");
    await click("button", "Board");
    await page.browser.wait(`${row(depth)}?.closest("[data-column]").dataset.column === "chats"`);
    await shot("chats-board");
    await click("button", "List");
    await page.browser.wait(row(depth));
    await run(`[...${row(depth)}.querySelectorAll("button")].find((it) => it.innerText === "Link").click()`);
    const offered = `document.querySelector("[data-link-picker] li button")`;
    await page.browser.wait(`${offered}?.innerText === "Measure the depth of the lake"`);
    await shot("chats-link");
    await run(`${offered}.click()`);
    await page.browser.wait(`!${row(depth)}`);
    await inGroup("In progress", "Measure the depth of the lake");
    assert.deepEqual([br("show", target)[0].status, br("show", target)[0].labels], ["in_progress", [`pi-${depth}`]]);
    await run(`[...${row(roads)}.querySelectorAll("button")].find((it) => it.innerText === "Make a bead").click()`);
    await page.browser.wait(`document.querySelector("form input")?.value === "Name the roads"`);
    await click("button", "Add");
    await page.browser.wait(`!${row(roads)}`);
    await inGroup("Needs you", "Name the roads");
    const made = br("list").issues.find((it: { title: string }) => it.title === "Name the roads");
    assert.deepEqual(br("show", made.id)[0].labels, [`pi-${roads}`]);
    for (const id of [target, made.id]) br("close", id);
  });

  it("says what became ready when a bead closes", async () => {
    const [first, then] = [br("create", "--title=Dig the well").id, br("create", "--title=Fill the pond").id];
    br("dep", "add", then, first);
    await inGroup("Ready", "Dig the well");
    await open("Dig the well");
    await sees("Unblocks");
    await click("[data-open] button", "More");
    await click('[role="menuitem"]', "Close");
    await page.browser.wait(`document.querySelector('[data-bead="${then}"][data-freed]')?.innerText.includes("Now ready")`);
    await shot("freed");
    br("close", then);
  });

  it("calls a bead stalled after a day, and resumes it in its own chat or a new one", async () => {
    const old = { status: "in_progress", priority: 2, issue_type: "task", created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z" };
    const make = (id: string, title: string, assignee: string) =>
      appendFileSync(join(app, ".beads/issues.jsonl"), `${JSON.stringify({ ...old, id, title, assignee, created_by: "yassin", source_repo: "app" })}\n`);
    const chat = await asServer(async (ctx) => {
      const things = await ctx.get(Things, {});
      const by = { kind: "person", person: page.as.person } as const;
      return (await makeWorkspace(things, SessionWorkspace, { workspace: inApp, name: "Bridge chat", input: {}, by }, ctx)).workspace;
    });
    make("app-bridge", "Paint the bridge", `pi-${chat}`);
    const archived = await asServer(async (ctx) => {
      const things = await ctx.get(Things, {});
      const by = { kind: "person", person: page.as.person } as const;
      const { workspace } = await makeWorkspace(things, SessionWorkspace, { workspace: inApp, name: "Old harbour chat", input: {}, by }, ctx);
      return workspace;
    });
    await (await page.server.client(page.as, context)).root(
      async (ctx) => (await ctx.get(Workspace, { workspace: inApp })).archiveWorkspace?.({ workspace: archived, archived: true }, ctx),
      context,
    );
    make("app-harbour", "Clean the harbour", `pi-${archived}`);
    make("app-gate", "Close the gate", "pi-01234567-89ab-cdef-0123-456789abcdef");
    make("app-tunnel", "Light the tunnel", "claude-01234567-89ab-cdef-0123-456789abcdef");
    br("sync", "--import-only");
    await inGroup("Stalled", "Paint the bridge");
    await inGroup("Stalled", "Light the tunnel");
    await shot("stalled");
    const resume = (id: string) => run(`document.querySelector('[data-bead="${id}"] button[title^="Tell its chat"]').click()`);
    await resume("app-bridge");
    await page.browser.wait(`location.pathname.includes("${chat}")`);
    await sees("Go on with");
    assert.equal(br("show", "app-bridge")[0].assignee, `pi-${chat}`);
    br("close", "app-bridge");

    for (const [id, title] of [
      ["app-harbour", "Clean the harbour"],
      ["app-gate", "Close the gate"],
    ] as const) {
      await click("a", "Beads");
      await inGroup("Stalled", title);
      await resume(id);
      await page.browser.wait(`location.pathname.startsWith("/w/") && document.querySelector('[data-chat-bead="${id}"]')`);
      assert.notEqual(br("show", id)[0].assignee, `pi-${archived}`);
      br("close", id);
    }

    await click("a", "Beads");
    await inGroup("Stalled", "Light the tunnel");
    await resume("app-tunnel");
    await sees("Work on");
    const [tunnel] = br("show", "app-tunnel");
    assert.deepEqual([tunnel.status, /^pi-/.test(tunnel.assignee)], ["in_progress", true]);

    br("update", "app-tunnel", "--add-label=human");
    br("comments", "add", "app-tunnel", "How bright?");
    const itsChat = tunnel.assignee.slice(3);
    await click("a", "Beads");
    await inGroup("Needs you", "Light the tunnel");
    await open("Light the tunnel");
    await type("[data-open] textarea", "Bright enough to read");
    await click("button", "Answer");
    await page.browser.wait(`!document.querySelector("[data-open] textarea")`);
    const chatLink = `document.querySelector('[data-bead="app-tunnel"] a[href*="${itsChat}"]')`;
    await page.browser.wait(chatLink);
    await run(`${chatLink}.click()`);
    await sees("Bright enough to read");
    await shot("answered");
    br("close", "app-tunnel");
    await page.open("/?app=pi.coding.app");
    await click("a", "Beads");
  });

  it("shows beads in a card that an agent draws, as they are now", async () => {
    const make = (title: string, ...more: string[]) => br("create", `--title=${title}`, ...more).id as string;
    const epic = make("Offline maps", "--type=epic");
    const [area, store, sync] = [make("Pick an area to keep", "--priority=1"), make("Store the tiles"), make("Sync when there is a network again")];
    for (const part of [area, store, sync]) br("dep", "add", part, epic, "--type=parent-child");
    br("dep", "add", sync, store);
    br("update", store, "--claim", "--actor=yassin");
    const ask = make("How large may an area be?", "--labels=human");
    br("dep", "add", ask, epic, "--type=parent-child");
    const old = make("Read the licence of the tiles");
    br("close", old);
    const card = `root = Col([one, Bead("${old}"), Bead("app-gone"), BeadProgress("${epic}"), Card([BeadPicker($next, ["${area}", "${sync}"]), Button("Work on this", @ToAssistant("Work on this one"))])])
$next = ""
one = Bead("${store}")`;
    const list = `root = Col([BeadList("ready", 2), BeadList("later")])`;
    const chat = await asServer(async (ctx) => {
      const things = await ctx.get(Things, {});
      const by = { kind: "person", person: page.as.person } as const;
      const script = [
        callAnswer(DRAW_TOOL, { parts: ["Bead", "BeadProgress", "BeadPicker", "BeadList"] }),
        callAnswer(DRAW_TOOL, { card }),
        "What shall I do next?",
        callAnswer(DRAW_TOOL, { card: list }),
        "These can start.",
      ];
      const provider = await testModelProvider(page.server, { workspace: inApp, by: page.as, script }, ctx);
      const input = { model: { provider, model: ids.model("faux-1"), thinking: "off" } } as const;
      return sessionOf((await makeWorkspace(things, SessionWorkspace, { workspace: inApp, name: "Maps", input, by }, ctx)).workspace);
    });
    const feed = async (ctx: Ctx<PiRoamPrincipal>) => {
      const { list } = await ctx.get(ThingsList, { workspace: chat, kind: AgentKind.name, from: "" });
      const [row] = (await until(list, ({ rows }) => rows.length > 0, ctx)).rows;
      const thing = row && idOf(AgentKind, row);
      assert.ok(thing);
      const conversation = await until((await ctx.get(AgentKind.contract, { workspace: chat, thing })).main, (main) => main !== null, ctx);
      assert.ok(conversation);
      return ctx.get(AgentConversation, { session: chat, conversation });
    };
    const asOwner = async <T>(act: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) => (await page.server.client(page.as, context)).root(act, context);
    await page.open(`/at/w/${chat}?app=pi.coding.app`);
    await asOwner(async (ctx) => (await feed(ctx)).submit?.({ parts: ["What is next?"], whenBusy: "followUp", requestId: uuidv7() }, ctx));
    const line = (id: string, among = "") => `document.querySelector('[data-genui-card] ${among} [data-card-bead="${id}"]')`;
    await sees("What shall I do next?");
    await page.browser.wait(`${line(store)}?.innerText.includes("In progress") && ${line(old)}?.innerText.includes("Closed")`);
    await sees("There is no bead app-gone any more.");
    await page.browser.wait(`document.querySelector("[data-card-progress]")?.innerText.includes("0 of 4")`);
    await page.browser.wait(`${line(sync, "[data-card-progress]")}?.title.startsWith("Waits for Store the tiles")`);
    await run(`${line(store)}.scrollIntoView({ block: "start" })`);
    await shot("card");

    br("close", store, "--actor=yassin");
    await page.browser.wait(`${line(store)}?.innerText.includes("Closed")`);
    await page.browser.wait(`document.querySelector("[data-card-progress]").innerText.includes("1 of 4")`);
    await page.browser.wait(`${line(sync, "[data-card-progress]")}?.title.startsWith("Ready")`);

    const press = async (element: string) => {
      await run(`${element}.scrollIntoView({ block: "center" })`);
      await new Promise((next) => setTimeout(next, 500));
      const { result } = (await run(
        `(() => { const { x, y, width, height } = ${element}.getBoundingClientRect(); return [x + width / 2, y + height / 2]; })()`,
      )) as {
        result: { value: [number, number] };
      };
      const [x, y] = result.value;
      for (const type of ["mousePressed", "mouseReleased"]) await page.browser.call("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
    };
    await press(`document.querySelector('[data-genui-card] input[value="${sync}"]')`);
    await page.browser.wait(`document.querySelector('[data-genui-card] input[value="${sync}"]').checked`);
    await shot("card-picked");
    await press(found("[data-genui-card] button", "Work on this"));
    await sees("These can start.");
    const said = await asOwner(async (ctx) => JSON.stringify(await (await feed(ctx)).entries?.({ limit: 50 }, ctx)));
    assert.ok(said.includes(`Work on this one\\n\\nnext: ${sync}`), said.slice(0, 4000));
    assert.match(said, /Bead\(id\)/);
    await page.browser.wait(`document.querySelectorAll('[data-card-beads="ready"] [data-card-bead]').length === 2`);
    await run(`document.querySelector('[data-card-beads="ready"]').scrollIntoView({ block: "center" })`);
    await shot("card-list");
    await run(`document.querySelector('[data-card-beads="ready"] li button').click()`);
    await page.browser.wait(`document.querySelector("[data-bead][data-open]")`);
    await shot("card-beside");
    await run(`document.documentElement.dataset.colorScheme = "light"`);
    await new Promise((next) => setTimeout(next, 300));
    await shot("card-light");
    await run(`document.documentElement.dataset.colorScheme = "dark"`);

    await fit(PHONE, true);
    await page.open(`/at/w/${chat}?app=pi.coding.app`);
    await page.browser.wait(`document.querySelector("[data-card-progress]") && document.documentElement.scrollWidth <= innerWidth`);
    await run(`document.querySelector("[data-card-progress]").scrollIntoView({ block: "center" })`);
    await shot("card-phone");
    await fit(DESKTOP, false);
  });

  it("fits a phone", async () => {
    await page.open("/?app=pi.coding.app");
    await click("a", "Beads");
    await sees("Show the time of the last sync");
    await page.browser.call("Emulation.setDeviceMetricsOverride", { width: PHONE.width, height: PHONE.height, deviceScaleFactor: 2, mobile: true });
    await page.browser.wait(`document.documentElement.scrollWidth <= innerWidth`);
    await shot("phone");
    // Roam has no SSH on Windows yet, and says so as an error.
    assert.deepEqual(
      page.server.errors.filter((it) => !inspect(it).includes("pi.ssh.access")),
      [],
    );
    assert.deepEqual(page.browser.errors.map(String), []);
  });
});
