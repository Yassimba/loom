// The page in a real Pi Roam, with stand-ins for `glab` and `gh`: it shows, merges, and gives work to Pi.
import assert from "node:assert/strict";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, describe, it } from "node:test";
import {
  type Ctx,
  BACKGROUND_CONTEXT as context,
  idOf,
  type PiRoamPrincipal,
  ThingsList,
  type TypedPath,
  until,
  type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentKind } from "@earendil-works/pi-roam/v1/sessions";
import { DESKTOP, owner as machineOwner, type OpenedPage, openPage, PHONE, TEST_MODEL_PROVIDER, within } from "@earendil-works/pi-roam/v1/testing";

// Roam builds no plugin whose folder holds the running Roam, as this repo's node_modules does: test a copy.
const loom = mkdtempSync(join(tmpdir(), "pipelines-"));
const root = resolve(import.meta.dirname, "../../..");
cpSync(join(root, "extensions/pipelines"), join(loom, "extensions/pipelines"), { recursive: true });
writeFileSync(join(loom, "package.json"), JSON.stringify({ type: "module", chord: { plugins: ["extensions/pipelines"] } }));

const HOST = "gitlab.example.com";
/** Plays GitLab: one project with a failed, a mergeable and a running merge request. It writes down what it is asked to do. */
const GLAB = `#!/usr/bin/env node
const { appendFileSync, existsSync } = require("node:fs");
const args = process.argv.slice(2), call = args.join(" "), did = __dirname + "/did";
const ago = (minutes) => new Date(Date.now() - minutes * 60000).toISOString();
const say = (it) => console.log(JSON.stringify(it));
const mr = (iid, title, status, more = {}) => ({ iid: String(iid), title, webUrl: "https://${HOST}/team/app/-/merge_requests/" + iid, draft: false, detailedMergeStatus: "MERGEABLE",
  updatedAt: ago(iid * 60), sourceBranch: "branch-" + iid, targetBranch: "main", diffHeadSha: "sha" + iid, project: { fullPath: "team/app" }, author: { name: "Ann Example", username: "ann", bot: false },
  headPipeline: { id: "gid://gitlab/Ci::Pipeline/" + iid, status, jobs: { nodes: status === "FAILED" ? [{ name: "unit tests", allowFailure: false }] : [] } }, ...more });
const merged = existsSync(did) && require("node:fs").readFileSync(did, "utf8").includes("merge_requests/2/merge");
const mine = [mr(1, "Read the settings once", "FAILED"), ...(merged ? [] : [mr(2, "Show the time of the last sync", "SUCCESS")]), mr(3, "Load the map in parts", "RUNNING")];
const job = (id, name, status, duration, stage, startedAt = ago(1)) => ({ id: "gid://gitlab/Ci::Build/" + id, name, status, duration, startedAt, allowFailure: false, stage: { name: stage } });
const pipeline = (id) => ({ path: "/team/app/-/pipelines/" + id, startedAt: ago(1), createdAt: ago(1), stages: { nodes: ["check", "build", "deploy"].map((name) => ({ name })) }, jobs: { nodes:
  id === "3" ? [job(1, "lint", "SUCCESS", 20, "check"), job(2, "unit tests", "RUNNING", null, "check"), job(3, "image", "CREATED", null, "build", null), job(4, "to test", "CREATED", null, "deploy", null)]
  : id === "1" ? [job(5, "lint", "SUCCESS", 21, "check"), job(6, "unit tests", "FAILED", 95, "check"), job(7, "image", "SKIPPED", null, "build", null)]
  : [job(8, "lint", "SUCCESS", 20, "check"), job(9, "unit tests", "SUCCESS", 150, "check"), job(10, "image", "SUCCESS", 90, "build"), job(11, "to test", "SUCCESS", 40, "deploy")] } });
const past = (id, status, ref, minutes) => ({ id: "gid://gitlab/Ci::Pipeline/" + id, status, ref, createdAt: ago(minutes) });
const runs = [...Array(40)].map((_, n) => past(100 + n, n % 7 === 3 ? "FAILED" : "SUCCESS", n % 7 === 3 ? "branch-1" : "main", 30 + n * 900))
  .concat(past(3, "RUNNING", "refs/merge-requests/3/head", 1), past(1, "FAILED", "refs/merge-requests/1/head", 60));
if (call.includes("--method")) { appendFileSync(did, call + "\\n"); say({}); }
else if (args[3] === "user") say({ username: "ann" });
else if (call.includes("currentUser")) say({ data: { currentUser: { authoredMergeRequests: { nodes: mine }, reviewRequestedMergeRequests: { nodes: [] } } } });
else if (call.includes("rootRef")) say({ data: { projects: { nodes: [{ fullPath: "team/app", webUrl: "https://${HOST}/team/app", archived: false, lastActivityAt: ago(1), userPermissions: { pushCode: true }, repository: { rootRef: "main" } }] } } });
else if (call.includes("mergeRequests(")) say({ data: { projects: { nodes: [{ mergeRequests: { nodes: mine } }] } } });
else if (call.includes("hasNextPage")) say({ data: { projects: { nodes: [{ fullPath: "team/app", pipelines: { pageInfo: { hasNextPage: false }, nodes: runs } }] } } });
else if (call.includes("pipelines(")) say({ data: { projects: { nodes: [{ fullPath: "team/app", pipelines: { nodes: [] } }] } } });
else if (call.includes("Pipeline/")) say({ data: { project: { pipeline: pipeline(/Pipeline\\/(\\d+)/.exec(call)[1]) } } });
else if (call.includes("/trace")) console.log("running 214 tests\\nAssertionError: expected 1 read of the settings, got 3\\n    at settings.test.ts:41");
else { console.error("no stand-in for " + call); process.exit(1); }
`;

const node = Number(process.versions.node.split(".")[0]);
describe("the page", { skip: node < 26 && "Roam's session workers need Node 26" }, () => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "pipelines-home-")));
  const app = join(home, "code/app");
  const { HOME, SHELL, PATH } = process.env;
  let page: OpenedPage;

  before(async () => {
    const bin = join(home, "bin");
    mkdirSync(bin);
    writeFileSync(join(bin, "glab"), GLAB);
    chmodSync(join(bin, "glab"), 0o755);
    mkdirSync(join(app, ".git"), { recursive: true });
    writeFileSync(join(app, ".git/config"), `[remote "origin"]\n\turl = git@${HOST}:team/app.git\n`);
    // The PATH of the login shell comes first, as on a real computer.
    writeFileSync(join(home, ".profile"), `export PATH="${bin}:${PATH}"\n`);
    Object.assign(process.env, { HOME: home, SHELL: "/bin/sh", PATH: `${bin}:${PATH}` });
    page = await openPage({ plugins: [loom, TEST_MODEL_PROVIDER], as: machineOwner, viewport: DESKTOP }, context);
    await asServer(async (ctx) => {
      const things = await ctx.get(Things, {});
      const workspace = await things.pi({}, ctx);
      const by = { kind: "person", person: page.as.person } as const;
      await makeWorkspace(things, Project, { workspace, name: "App", input: { folder: app as TypedPath }, by }, ctx);
    });
    await page.open("/?app=pi.coding.app");
    await click("a", "Pipelines");
    await sees("Load the map in parts");
  });

  after(async () => {
    await page?.close(context);
    Object.assign(process.env, { HOME, SHELL, PATH });
    for (const dir of [loom, home]) rmSync(dir, { recursive: true, force: true });
  });

  const asServer = <T>(act: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) => page.server.host.root(act, context);
  const sees = (words: string) => page.browser.wait(`document.body.innerText.includes(${JSON.stringify(words)})`);
  const run = (expression: string) => page.browser.call("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  /** The element of this kind that says `words`, in the first line that says `line`. */
  const found = (kind: string, words: string, line = "") =>
    `[...document.querySelectorAll(${JSON.stringify(kind)})].find((it) => it.innerText.trim() === ${JSON.stringify(words)} && (${JSON.stringify(line)} === "" || it.closest("li")?.innerText.includes(${JSON.stringify(line)})))`;
  const click = async (kind: string, words: string, line?: string) => {
    await page.browser.wait(found(kind, words, line));
    await run(`${found(kind, words, line)}.click()`);
  };
  const shot = async (name: string) => {
    if (process.env.PIPELINES_SHOTS) await page.browser.screenshot(join(process.env.PIPELINES_SHOTS, `${name}.png`));
  };

  it("says what failed, what can merge and how long the rest takes", async () => {
    for (const words of ["unit tests", "Show the time of the last sync", "4 min", "app"]) await sees(words);
    // What the icons say is also there in words.
    for (const words of ["unit tests failed", "Ready to merge"]) await page.browser.wait(`document.body.textContent.includes(${JSON.stringify(words)})`);
    await run(`[...document.querySelectorAll("button[aria-expanded]")].find((it) => it.innerText.includes("Load the map"))?.click()`);
    await sees("deploy");
    await shot("running");
    // Its project is below its title.
    await page.browser.call("Emulation.setDeviceMetricsOverride", { width: 1000, height: 800, deviceScaleFactor: 1, mobile: false });
    await page.browser.wait(
      `(() => { const [name, title] = ["app", "Load the map in parts"].map((words) => [...document.querySelectorAll("li span")].find((it) => it.innerText === words && it.closest("li").innerText.includes("Load the map"))?.getBoundingClientRect()); return name && title && name.top >= title.bottom - 1; })()`,
    );
    await shot("medium");
    await page.browser.call("Emulation.setDeviceMetricsOverride", { width: DESKTOP.width, height: DESKTOP.height, deviceScaleFactor: 1, mobile: false });
    await run(`[...document.querySelectorAll("button[aria-expanded]")].find((it) => it.innerText.includes("Read the settings"))?.click()`);
    await sees("AssertionError: expected 1 read of the settings, got 3");
    await shot("failed");
    // The log is inside its job. Another job opens in its place, and pressing it again closes it.
    const job = (name: string) => `[...document.querySelectorAll("li")].find((it) => it.querySelector(":scope > div > button[aria-label^='${name}']"))`;
    const stages = `[...document.querySelectorAll("ol > li")].some((it) => it.innerText.trim() === "build")`;
    await page.browser.wait(`${job("unit tests")}?.querySelector("pre") && ${stages}`);
    await run(`${job("lint")}.querySelector("button").click()`);
    await page.browser.wait(`${job("lint")}?.querySelector("pre") && !${job("unit tests")}.querySelector("pre")`);
    await run(`${job("lint")}.querySelector("button").click()`);
    await page.browser.wait(`document.querySelector("li pre") === null`);
  });

  it("finds with the slash key, and says when nothing matches", async () => {
    await page.browser.call("Input.dispatchKeyEvent", { type: "keyDown", key: "/", code: "Slash", text: "/", windowsVirtualKeyCode: 191 });
    await page.browser.wait(`document.activeElement?.hasAttribute("data-pipelines-search")`);
    await page.browser.call("Input.insertText", { text: "nowhere" });
    await sees("Nothing matches “nowhere”.");
    await run(`document.activeElement.select()`);
    await page.browser.call("Input.insertText", { text: "sync ann" });
    await page.browser.wait(`!document.body.innerText.includes("Read the settings once")`);
    await sees("Show the time of the last sync");
    await run(`document.activeElement.select()`);
    await page.browser.call("Input.insertText", { text: " " });
    await sees("Read the settings once");
  });

  it("shows the runs of a day, and closes them again", async () => {
    const cell = `document.querySelector('[data-project] [data-back="0"]')`;
    await run(`${cell}.click()`);
    await page.browser.wait(`document.querySelector("[data-open] > [data-project]") && /Today: \\d+ runs?/.test(document.body.innerText)`);
    await sees("!3");
    await run(`${cell}.click()`);
    await page.browser.wait(`!document.querySelector("[data-open] > [data-project]")`);
  });

  it("opens a change where it was pressed, not also where else it is", async () => {
    const project = `document.querySelector("[data-project] button")`;
    const opened = `[...document.querySelectorAll("button[aria-expanded=true]")].filter((it) => it.innerText.includes("Show the time")).length`;
    await run(`${project}.click()`);
    const rows = `[...document.querySelectorAll("button[aria-expanded]")].filter((it) => it.innerText.includes("Show the time"))`;
    await page.browser.wait(`${rows}.length === 2`);
    await run(`${rows}[1].click()`);
    await page.browser.wait(`${opened} === 1 && ${rows}[1].getAttribute("aria-expanded") === "true"`);
    await run(`${rows}[1].click()`);
    await run(`${project}.click()`);
    await page.browser.wait(`${rows}.length === 1`);
    await run(`[...document.querySelectorAll("button[aria-expanded]")].find((it) => it.innerText.includes("Read the settings")).click()`);
  });

  it("shows at once that failed jobs run again", async () => {
    const asked = () => readFileSync(join(home, "bin/did"), "utf8");
    await click("button", "Rerun");
    for (let tries = 0; tries < 50 && !existsSync(join(home, "bin/did")); tries++) await new Promise((next) => setTimeout(next, 100));
    assert.match(asked(), /pipelines\/1\/retry --method POST/);
    rmSync(join(home, "bin/did"));
  });

  it("asks before it merges, and merges what it showed", async () => {
    await click("button", "Merge", "Show the time of the last sync");
    await sees("Merge !2 into main?");
    await shot("merge");
    assert.throws(() => readFileSync(join(home, "bin/did")), "nothing happens before you say so");
    await click("[data-things-confirm-popover] button", "Merge");
    await page.browser.wait(`!document.body.innerText.includes("Show the time of the last sync")`);
    assert.match(readFileSync(join(home, "bin/did"), "utf8"), /merge_requests\/2\/merge --method PUT -f sha=sha2/);
  });

  it("fits a phone", async () => {
    await page.browser.call("Emulation.setDeviceMetricsOverride", { width: PHONE.width, height: PHONE.height, deviceScaleFactor: 2, mobile: true });
    await sees("Read the settings once");
    await page.browser.wait(`document.documentElement.scrollWidth <= innerWidth`);
    await shot("phone");
    await page.browser.call("Emulation.setDeviceMetricsOverride", { width: DESKTOP.width, height: DESKTOP.height, deviceScaleFactor: 1, mobile: false });
  });

  it("gives a failed pipeline to Pi, in the project and with the log", async () => {
    await click("button", "Fix", "Read the settings once");
    await sees("Find the cause, fix it on the branch");
    await sees("AssertionError: expected 1 read of the settings, got 3");
    await shot("asked");
    // Its line in the sidebar has the chat's id.
    const link = `[...document.querySelectorAll("a")].find((it) => it.innerText.startsWith("Fix: Read the settings"))?.getAttribute("href")`;
    await page.browser.wait(link);
    const { result } = (await run(link)) as { result: { value: string } };
    const workspace = /\/w\/([\w-]+)/.exec(result.value)?.[1] as WorkspaceId;
    await asServer(async (ctx) => {
      const things = await ctx.get(ThingsList, { workspace, kind: AgentKind.name, from: "" });
      const row = (await until(things.list, ({ rows }) => rows.length > 0, within("the agent", ctx))).rows[0];
      const agent = await ctx.get(AgentKind.contract, {
        workspace,
        thing: idOf(AgentKind, row as NonNullable<typeof row>) as NonNullable<ReturnType<typeof idOf<typeof AgentKind>>>,
      });
      const location = await until(agent.location, (it) => it !== null, within("where it works", ctx));
      assert.equal(location?.folder, app);
    });
    assert.deepEqual(page.server.errors, []);
    assert.deepEqual(page.browser.errors, []);
  });
});
