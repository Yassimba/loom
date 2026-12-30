// The page in a real Pi Roam, with stand-ins for GitLab and GitHub: it connects, shows, merges, and gives work to Pi.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer as createProxy } from "node:http";
import { createServer } from "node:https";
import { type AddressInfo, connect } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, describe, it } from "node:test";
import { getCACertificates, setDefaultCACertificates } from "node:tls";
import { gzipSync } from "node:zlib";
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
/** A project comes from there too, but at first nobody connects it. */
const OTHER = "github.com";
const OTHER_TOKEN = "ghp_example";
/** Where GitHub keeps its logs. */
const LOGS = "logs.example.com";
const TOKEN = "glpat-example";
const did: string[] = [];
let revoked = false;
const ago = (minutes: number) => new Date(Date.now() - minutes * 60000).toISOString();
const mr = (iid: number, title: string, status: string) => ({
  iid: String(iid),
  title,
  webUrl: `https://${HOST}/team/app/-/merge_requests/${iid}`,
  draft: false,
  detailedMergeStatus: "MERGEABLE",
  updatedAt: ago(iid * 60),
  sourceBranch: `branch-${iid}`,
  targetBranch: "main",
  diffHeadSha: `sha${iid}`,
  project: { fullPath: "team/app" },
  author: { name: "Ann Example", username: "ann", bot: false },
  headPipeline: { id: `gid://gitlab/Ci::Pipeline/${iid}`, status, jobs: { nodes: status === "FAILED" ? [{ name: "unit tests", allowFailure: false }] : [] } },
});
const job = (id: number, name: string, status: string, duration: number | null, stage: string, startedAt: string | null = ago(1)) => ({
  id: `gid://gitlab/Ci::Build/${id}`,
  name,
  status,
  duration,
  startedAt,
  allowFailure: false,
  stage: { name: stage },
});
const pipeline = (id?: string) => ({
  path: `/team/app/-/pipelines/${id}`,
  startedAt: ago(1),
  createdAt: ago(1),
  stages: { nodes: ["check", "build", "deploy"].map((name) => ({ name })) },
  jobs: {
    nodes:
      id === "3"
        ? [
            job(1, "lint", "SUCCESS", 20, "check"),
            job(2, "unit tests", "RUNNING", null, "check"),
            job(3, "image", "CREATED", null, "build", null),
            job(4, "to test", "CREATED", null, "deploy", null),
          ]
        : id === "1"
          ? [
              job(5, "lint", "SUCCESS", 21, "check"),
              job(6, "unit tests", "FAILED", 95, "check"),
              job(7, "image", "SKIPPED", null, "build", null),
              job(12, "report", "SUCCESS", 5, "deploy"),
            ]
          : [
              job(8, "lint", "SUCCESS", 20, "check"),
              job(9, "unit tests", "SUCCESS", 150, "check"),
              job(10, "image", "SUCCESS", 90, "build"),
              job(11, "to test", "SUCCESS", 40, "deploy"),
            ],
  },
});
const past = (id: number, status: string, ref: string, minutes: number) => ({ id: `gid://gitlab/Ci::Pipeline/${id}`, status, ref, createdAt: ago(minutes) });
const runs = [...Array(40)]
  .map((_, n) => past(100 + n, n % 7 === 3 ? "FAILED" : "SUCCESS", n % 7 === 3 ? "branch-1" : "main", 30 + n * 900))
  .concat(past(3, "RUNNING", "refs/merge-requests/3/head", 1), past(1, "FAILED", "refs/merge-requests/1/head", 60));

/** Plays GitLab: one project with a failed, a mergeable and a running merge request. It keeps what it is asked to do. */
function answer(method: string, path: string, body: string, token: string): [number, unknown] {
  const merged = did.some((it) => it.includes("merge_requests/2/merge"));
  const mine = [
    mr(1, "Read the settings once", "FAILED"),
    ...(merged ? [] : [mr(2, "Show the time of the last sync", "SUCCESS")]),
    mr(3, "Load the map in parts", "RUNNING"),
  ];
  if (revoked || token !== TOKEN) return [401, { message: "401 Unauthorized" }];
  if (path === "personal_access_tokens/self") return [200, { scopes: ["api"] }];
  if (method !== "GET" && path !== "graphql") {
    did.push(`${method} ${path} ${body}`);
    return [200, {}];
  }
  if (body.includes("authoredMergeRequests"))
    return [200, { data: { currentUser: { authoredMergeRequests: { nodes: mine }, reviewRequestedMergeRequests: { nodes: [] } } } }];
  if (body.includes("rootRef"))
    return [
      200,
      {
        data: {
          currentUser: { username: "ann" },
          projects: {
            nodes: [
              {
                fullPath: "team/app",
                webUrl: `https://${HOST}/team/app`,
                archived: false,
                lastActivityAt: ago(1),
                userPermissions: { pushCode: true },
                repository: { rootRef: "main" },
              },
            ],
          },
        },
      },
    ];
  if (body.includes("mergeRequests(")) return [200, { data: { projects: { nodes: [{ mergeRequests: { nodes: mine } }] } } }];
  if (body.includes("count")) return [200, { data: { projects: { nodes: [{ fullPath: "team/app", pipelines: { count: runs.length, nodes: runs } }] } } }];
  if (body.includes("pipelines(")) return [200, { data: { projects: { nodes: [{ fullPath: "team/app", pipelines: { nodes: [] } }] } } }];
  if (body.includes("Pipeline/")) return [200, { data: { project: { pipeline: pipeline(/Pipeline\/(\d+)/.exec(body)?.[1]) } } }];
  if (path.endsWith("/trace")) return [200, "running 214 tests\nAssertionError: expected 1 read of the settings, got 3\n    at settings.test.ts:41"];
  return [404, { message: `no stand-in for ${path} ${body}` }];
}

/** Plays GitHub: one project with a failed pull request. */
function answerOfGitHub(path: string, body: string, token: string): [number, unknown, Record<string, string>?] {
  const scopes = { ghp_example: "repo, workflow", ghp_narrow: "gist, read:org" }[token];
  if (scopes === undefined) return [401, { message: "Bad credentials" }];
  if (path === "user") return [200, { login: "ann" }, { "x-oauth-scopes": scopes }];
  const checks = { state: "FAILURE", contexts: { nodes: [{ name: "smoke", conclusion: "FAILURE" }] } };
  const repository = { nameWithOwner: "team/lib", url: "https://github.com/team/lib", viewerPermission: "ADMIN" };
  const change = {
    ...{ number: 9, title: "Sort the list by name", url: "https://github.com/team/lib/pull/9", isDraft: false, mergeable: "MERGEABLE" },
    ...{ mergeStateStatus: "CLEAN", reviewDecision: null, updatedAt: ago(5), headRefName: "sort", baseRefName: "main", headRefOid: "f00" },
    ...{ author: { __typename: "User", login: "ann" }, repository, reviewThreads: { nodes: [] } },
    commits: { nodes: [{ commit: { statusCheckRollup: checks } }] },
  };
  if (body.includes("viewer{pullRequests")) return [200, { data: { viewer: { pullRequests: { nodes: [change] } }, search: { nodes: [] } } }];
  if (body.includes("pullRequests(")) return [200, { data: { r0: { pullRequests: { nodes: [change] } } } }];
  if (body.includes("defaultBranchRef"))
    return [200, { data: { viewer: { login: "ann" }, r0: { ...repository, isArchived: false, pushedAt: ago(5), defaultBranchRef: { name: "main" } } } }];
  const run = {
    ...{ id: 1, name: "CI", event: "push", head_sha: "f00", head_branch: "sort", status: "completed", conclusion: "failure" },
    ...{ created_at: ago(5), run_started_at: ago(5), html_url: "https://github.com/team/lib/actions/runs/1" },
  };
  if (path.startsWith("repos/team/lib/actions/runs?")) return [200, { total_count: 1, workflow_runs: [run] }];
  const job = { id: 7, name: "smoke", html_url: "https://github.com/team/lib/job/7", status: "completed", conclusion: "failure" };
  if (path.includes("runs/1/jobs")) return [200, { jobs: [{ ...job, started_at: ago(5), completed_at: ago(4) }] }];
  if (path.endsWith("jobs/7/logs")) return [302, "", { location: `https://${LOGS}/7` }];
  return [404, { message: `no stand-in for ${path} ${body}` }];
}

const node = Number(process.versions.node.split(".")[0]);
describe("the page", { skip: node < 26 && "Roam's session workers need Node 26" }, () => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "pipelines-home-")));
  const app = join(home, "code/app");
  const { HOME, SHELL } = process.env;
  let page: OpenedPage;
  let gitlab: ReturnType<typeof createServer>;

  before(async () => {
    // Sites with a certificate of their own, which only answer through the proxy that the login shell names.
    const [key, cert] = [join(home, "key.pem"), join(home, "cert.pem")];
    const about = ["-subj", `/CN=${HOST}`, "-addext", `subjectAltName=${[HOST, `api.${OTHER}`, LOGS].map((name) => `DNS:${name}`)}`, "-days", "2"];
    execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", cert, ...about], { stdio: "ignore" });
    setDefaultCACertificates([...getCACertificates(), readFileSync(cert, "utf8")]);
    gitlab = createServer({ key: readFileSync(key), cert: readFileSync(cert) }, async (request, response) => {
      let body = "";
      for await (const part of request) body += part;
      const { host, authorization = "" } = request.headers;
      const token = authorization.replace("Bearer ", "");
      const path = (request.url ?? "").replace(/^\/(api\/(v4\/)?)?/, "");
      const answers = (): [number, unknown, Record<string, string>?] => {
        if (host === HOST) return answer(request.method ?? "", path, body, token);
        if (host === `api.${OTHER}`) return answerOfGitHub(path, body, token);
        return [200, token === "" ? "ReferenceError: names is not defined" : "the token came here too"];
      };
      const [status, it, headers = {}] = answers();
      const text = typeof it === "string" ? it : JSON.stringify(it);
      // Small, as both sites send it.
      if (request.headers["accept-encoding"] !== "gzip") return response.writeHead(400).end("asks for all of it");
      response.writeHead(status, { ...headers, "content-encoding": "gzip" }).end(gzipSync(text));
    });
    const proxy = createProxy().on("connect", (request, socket) => {
      assert.ok(
        [HOST, `api.${OTHER}`, LOGS].some((name) => request.url === `${name}:443`),
        request.url,
      );
      const through = connect((gitlab.address() as AddressInfo).port, "127.0.0.1", () => {
        socket.write("HTTP/1.1 200 OK\r\n\r\n");
        through.pipe(socket).pipe(through);
      });
      for (const end of [through, socket]) end.on("error", () => {});
    });
    for (const server of [gitlab, proxy]) {
      server.unref();
      await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    }
    mkdirSync(app, { recursive: true });
    const git = (...args: string[]) => execFileSync("git", ["-C", app, ...args], { stdio: "ignore" });
    git("init");
    git("remote", "add", "origin", `git@${HOST}:team/app.git`);
    git("remote", "add", "mirror", `git@${OTHER}:team/lib.git`);
    writeFileSync(join(home, ".profile"), `export HTTPS_PROXY=http://127.0.0.1:${(proxy.address() as AddressInfo).port}\n`);
    Object.assign(process.env, { HOME: home, SHELL: "/bin/sh" });
    page = await openPage({ plugins: [loom, TEST_MODEL_PROVIDER], as: machineOwner, viewport: DESKTOP }, context);
    await asServer(async (ctx) => {
      const things = await ctx.get(Things, {});
      const workspace = await things.pi({}, ctx);
      const by = { kind: "person", person: page.as.person } as const;
      await makeWorkspace(things, Project, { workspace, name: "App", input: { folder: app as TypedPath }, by }, ctx);
    });
    await page.open("/?app=pi.coding.app");
    await click("a", "Pipelines");
  });

  after(async () => {
    await page?.close(context);
    Object.assign(process.env, { HOME, SHELL });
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

  it("helps to connect a site, one question at a time", async () => {
    // Nothing to search yet: only the question.
    await sees("Connect a site");
    await page.browser.wait(`!document.querySelector("[data-pipelines-search]")`);
    await shot("connect-which");
    await run(`[...document.querySelectorAll("li button")].find((it) => it.innerText.includes("${HOST}")).click()`);
    await sees(`Connect ${HOST}`);
    await page.browser.wait(`document.querySelector('a[href^="https://${HOST}/-/user_settings/personal_access_tokens"][href*="scopes=api"]')`);
    // The focus goes along, for who uses the keyboard or hears the page.
    await page.browser.wait(`document.activeElement?.innerText === "Connect ${HOST}"`);
    await shot("connect-make");
    await click("button", "I have a token");
    await page.browser.wait(`document.activeElement?.type === "password"`);
    await shot("connect-paste");
    const paste = async (token: string) => {
      await run(`document.querySelector("input[type=password]").focus(), document.activeElement.select()`);
      await page.browser.call("Input.insertText", { text: token });
      await click("button", "Connect");
    };
    await paste("glpat-wrong");
    await sees("This token doesn’t work");
    await page.browser.wait(`document.querySelector("input[type=password]").getAttribute("aria-invalid") === "true"`);
    await shot("connect-wrong");
    // A new try is not wrong yet.
    await page.browser.call("Input.insertText", { text: "x" });
    await page.browser.wait(`!document.body.innerText.includes("This token doesn’t work")`);
    await paste(TOKEN);
    await sees("Load the map in parts");
  });

  it("says in one line that another site is not connected, and comes back from there", async () => {
    await sees(`${OTHER} is not connected`);
    await shot("connect-line");
    await click("button", "Connect");
    await sees(`Connect ${OTHER}`);
    await shot("connect-other");
    await page.browser.call("Emulation.setDeviceMetricsOverride", { width: PHONE.width, height: PHONE.height, deviceScaleFactor: 2, mobile: true });
    await page.browser.wait(`document.documentElement.scrollWidth <= innerWidth`);
    await shot("connect-phone");
    await page.browser.call("Emulation.setDeviceMetricsOverride", { width: DESKTOP.width, height: DESKTOP.height, deviceScaleFactor: 1, mobile: false });
    await click("button", "Back");
    await sees("Load the map in parts");
  });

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
    // Its stages are beside each other, with lines between them, and what failed is on the first line.
    const block = (name: string) => `document.querySelector("li[data-open] ol button[aria-label^='${name}']")`;
    const left = (name: string) => `${block(name)}.getBoundingClientRect().left`;
    await page.browser.wait(`${left("lint")} === ${left("unit tests")} && ${left("unit tests")} < ${left("image")} && ${left("image")} < ${left("report")}`);
    await page.browser.wait(`${block("unit tests")}.getBoundingClientRect().top === ${block("image")}.getBoundingClientRect().top`);
    assert.deepEqual((await run(`[...document.querySelectorAll("li[data-open] ol svg[data-kind]")].map((it) => it.dataset.kind).join()`)).result, {
      type: "string",
      value: "ahead,ahead,ahead,ahead,ahead",
    });
    // One log at a time: another job's comes in its place, and pressing that again closes it.
    const log = `document.querySelector("li[data-open] section")?.getAttribute("aria-label")`;
    await page.browser.wait(`${log} === "unit tests" && ${block("unit tests")}.getAttribute("aria-pressed") === "true"`);
    await run(`${block("lint")}.click()`);
    await page.browser.wait(`${log} === "lint" && ${block("unit tests")}.getAttribute("aria-pressed") === "false"`);
    await run(`${block("lint")}.click()`);
    await page.browser.wait(`${log} === undefined`);
    await run(`${block("unit tests")}.click()`);
    await sees("AssertionError: expected 1 read of the settings, got 3");
  });

  it("finds with the slash key, and says when nothing matches", async () => {
    await page.browser.call("Input.dispatchKeyEvent", { type: "keyDown", key: "/", code: "Slash", text: "/", windowsVirtualKeyCode: 191 });
    await page.browser.wait(`document.activeElement?.hasAttribute("data-pipelines-search")`);
    await page.browser.call("Input.insertText", { text: "nowhere" });
    await sees("No results");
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
    await run(`document.querySelector("button[aria-label=Rerun]").click()`);
    for (let tries = 0; tries < 50 && did.length === 0; tries++) await new Promise((next) => setTimeout(next, 100));
    assert.match(did[0] ?? "", /^POST projects\/team%2Fapp\/pipelines\/1\/retry/);
    did.length = 0;
  });

  it("asks before it merges, and merges what it showed", async () => {
    await click("button", "Merge", "Show the time of the last sync");
    await sees("Merge !2 into main?");
    await shot("merge");
    assert.deepEqual(did, [], "nothing happens before you say so");
    await click("[data-things-confirm-popover] button", "Merge");
    await page.browser.wait(`!document.body.innerText.includes("Show the time of the last sync")`);
    assert.match(did[0] ?? "", /^PUT .*merge_requests\/2\/merge {"sha":"sha2"}/);
  });

  it("fits a phone", async () => {
    await page.browser.call("Emulation.setDeviceMetricsOverride", { width: PHONE.width, height: PHONE.height, deviceScaleFactor: 2, mobile: true });
    await sees("Read the settings once");
    await page.browser.wait(`document.documentElement.scrollWidth <= innerWidth`);
    await shot("phone");
    await page.browser.call("Emulation.setDeviceMetricsOverride", { width: DESKTOP.width, height: DESKTOP.height, deviceScaleFactor: 1, mobile: false });
  });

  it("keeps what it had when a token ends, and says that it can be old", async () => {
    revoked = true;
    // It reads again when it comes into view, though not within ten seconds.
    await page.browser.wait(
      `(document.dispatchEvent(new Event("visibilitychange")), document.body.innerText.includes("${HOST} is not connected. This may be outdated."))`,
    );
    await sees("Read the settings once");
    await shot("connect-old");
    revoked = false;
    await click("button", "Connect");
    await run(`[...document.querySelectorAll("li button")].find((it) => it.innerText.includes("${HOST}")).click()`);
    await click("button", "I have a token");
    await page.browser.wait(`document.activeElement?.type === "password"`);
    await page.browser.call("Input.insertText", { text: TOKEN });
    await click("button", "Connect");
    await sees(`${OTHER} is not connected`);
    await sees("Read the settings once");
  });

  it("connects GitHub too, and gets its log without giving the token to another server", async () => {
    await click("button", "Connect");
    await page.browser.wait(`document.querySelector('a[href="https://github.com/settings/tokens/new?description=Pipelines+in+Pi&scopes=repo,workflow"]')`);
    await shot("connect-github");
    await click("button", "I have a token");
    const paste = async (token: string) => {
      await page.browser.wait(`document.querySelector("input[type=password]")`);
      await run(`document.querySelector("input[type=password]").focus(), document.activeElement.select()`);
      await page.browser.call("Input.insertText", { text: token });
      await click("button", "Connect");
    };
    await paste("ghp_narrow");
    await sees("This token needs the permission “repo”.");
    await paste(OTHER_TOKEN);
    await sees("Sort the list by name");
    await page.browser.wait(`!document.body.innerText.includes("not connected")`);
    await run(`[...document.querySelectorAll("button[aria-expanded]")].find((it) => it.innerText.includes("Sort the list"))?.click()`);
    await sees("ReferenceError: names is not defined");
    await sees("#9");
    await shot("github");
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
