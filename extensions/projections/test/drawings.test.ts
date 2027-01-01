import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";
import { emptyFrame } from "../frame.ts";
import { heard } from "../src/bridge.ts";
import { describeDrawing, drawAhead, drawPage, factsIn, listDrawings } from "../src/drawings.ts";
import { labelsOf } from "../src/labels.ts";
import { additions } from "../src/page.ts";
import { findProgram, isNewEnough, type Run } from "../src/program.ts";
import { formatShown, parseShown } from "../src/route.ts";

const program = join(import.meta.dirname, "program.mjs");

describe("drawings", { skip: process.platform === "win32" && "The plugin needs a POSIX shell" }, () => {
  const home = mkdtempSync(join(tmpdir(), "projections-"));
  const app = join(home, "app");
  const folder = join(home, "pages");
  const log = join(home, "log");
  const env = { ...process.env, HOME: home, PROJECTIONS_LOG: log };
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd: app, env, encoding: "utf8" }).trim();
  const runWith =
    (more: object, cwd = app): Run =>
    async ([command = "", ...args]) => {
      const { status, stdout, stderr } = spawnSync(command, args, { cwd, env: { ...env, ...more }, encoding: "utf8" });
      return { code: status ?? 1, stdout, stderr };
    };
  const run = runWith({});
  const draw = (what: { id: string; before?: string; after?: string }, more: { run?: boolean; again?: boolean; old?: boolean } = {}) =>
    drawPage(run, program, { folder, run: false, again: false, old: false, ...what, ...more });
  const pathOf = async (drawn: ReturnType<typeof draw>) => {
    const it = await drawn;
    assert.equal(it.kind, "drawn");
    return it.kind === "drawn" ? it.path : "";
  };
  const timesDrawn = () => (existsSync(log) ? readFileSync(log, "utf8").split("\n") : []).filter((line) => line.includes("--html=")).length;
  let first = "";

  before(() => {
    mkdirSync(app);
    git("init", "-qb", "main");
    writeFileSync(join(app, "a.txt"), "1");
    git("add", ".");
    git("commit", "-qm", "one");
    first = git("rev-parse", "HEAD");
    git("switch", "-qc", "feature");
    git("commit", "-qm", "two", "--allow-empty");
    git("switch", "-q", "main");
    git("commit", "-qm", "three", "--allow-empty");
    git("switch", "-q", "feature");
  });
  beforeEach(() => rmSync(log, { force: true }));
  after(() => rmSync(home, { recursive: true, force: true }));

  it("lists the project's own drawings first and says why one can't be drawn, and nothing outside a repository", async () => {
    const list = await listDrawings(run, program);
    assert.deepEqual(
      list?.drawings.map(({ id, isOwn, runsCode, problem }) => [id, isOwn, runsCode, problem]),
      [
        ["database", true, true, undefined],
        ["packages", false, false, undefined],
        ["jobs", false, false, undefined],
        ["api", false, false, "Install TypeScript"],
        [".github/projections/x/projection.json", true, false, ".github/projections/x/projection.json: id is missing"],
      ],
    );
    assert.equal(await listDrawings(runWith({}, home), program), undefined);
  });

  it("draws a page once, and again when a file changes or someone asks", async () => {
    const path = await pathOf(draw({ id: "packages" }));
    assert.match(readFileSync(path, "utf8"), /<\/style>$/, "it is fitted to Pi");
    assert.equal(await pathOf(draw({ id: "packages" })), path);
    assert.equal(timesDrawn(), 1);
    assert.equal(await pathOf(draw({ id: "packages" }, { again: true })), path);
    assert.equal(timesDrawn(), 2);
    writeFileSync(join(app, "new.txt"), "1");
    const next = await pathOf(draw({ id: "packages" }));
    writeFileSync(join(app, "new.txt"), "2");
    assert.equal(new Set([path, next, await pathOf(draw({ id: "packages" }))]).size, 3);
    rmSync(join(app, "new.txt"));
  });

  it("compares with where the branch started", async () => {
    await pathOf(draw({ id: "packages", before: "main" }));
    assert.match(readFileSync(log, "utf8"), new RegExp(`^compare ${first} `, "m"));
  });

  it("says how much changed, also for a page that is still there", async () => {
    const changes = { added: 3, removed: 0, modified: 1 };
    for (const _ of [1, 2]) {
      const drawn = await draw({ id: "jobs", before: "main" });
      assert.deepEqual(drawn.kind === "drawn" && drawn.changes, changes);
    }
    assert.equal(timesDrawn(), 1);
    assert.equal("changes" in (await draw({ id: "jobs" })), false);
  });

  it("gives the last page at once when the code changed, also in another chat, and says whether the new one differs", async () => {
    const other = join(home, "other chat");
    const first = await draw({ id: "jobs" });
    assert.ok(first.kind === "drawn");
    writeFileSync(join(app, "b.txt"), "not drawn");
    rmSync(log, { force: true });
    const old = await drawPage(run, program, { folder: other, run: false, again: false, old: true, id: "jobs" });
    assert.deepEqual(old, { ...first, isOld: true, path: first.path.replace(folder, other) });
    assert.ok(existsSync(old.path));
    assert.equal(timesDrawn(), 0);
    const now = await draw({ id: "jobs" });
    assert.ok(now.kind === "drawn");
    assert.deepEqual([now.same, now.isOld], [first.same, undefined]);
    writeFileSync(join(app, "a.txt"), "drawn");
    const changed = await draw({ id: "jobs" });
    assert.notEqual(changed.kind === "drawn" && changed.same, first.same);
    writeFileSync(join(app, "a.txt"), "1");
    rmSync(join(app, "b.txt"));
  });

  it("draws ahead what someone will open, without running code of the repository", async () => {
    git("switch", "-qc", "ahead");
    writeFileSync(join(app, "a.txt"), "ahead");
    git("commit", "-qam", "four");
    await drawAhead(run, program);
    assert.equal(timesDrawn(), 2);
    assert.doesNotMatch(readFileSync(log, "utf8"), /--trust|database/);
    rmSync(log, { force: true });
    await drawAhead(run, program);
    await pathOf(draw({ id: "jobs", before: "main" }));
    assert.equal(timesDrawn(), 0);
    git("switch", "-q", "feature");
  });

  it("draws once for two who ask at the same time", async () => {
    writeFileSync(join(app, "b.txt"), "both");
    await Promise.all([pathOf(draw({ id: "jobs" })), pathOf(draw({ id: "jobs" }))]);
    assert.equal(timesDrawn(), 1);
    rmSync(join(app, "b.txt"));
  });

  it("keeps the list of drawings, and gives the last one when the code changed", async () => {
    await listDrawings(run, program);
    rmSync(log, { force: true });
    assert.equal((await listDrawings(run, program))?.isOld, false);
    writeFileSync(join(app, "b.txt"), "1");
    assert.equal((await listDrawings(run, program, true))?.isOld, true);
    assert.equal(existsSync(log), false);
    assert.equal((await listDrawings(run, program))?.isOld, false);
    assert.match(readFileSync(log, "utf8"), /^list /);
    rmSync(join(app, "b.txt"));
  });

  it("runs no code of the repository until someone allows it", async () => {
    assert.deepEqual(await draw({ id: "database" }), { kind: "runsCode" });
    assert.deepEqual(await describeDrawing(run, program, { id: "database" }), { kind: "runsCode" });
    await pathOf(draw({ id: "database" }, { run: true }));
    writeFileSync(join(app, "b.txt"), "2");
    assert.deepEqual(await draw({ id: "database" }, { old: true }), { kind: "runsCode" });
    rmSync(join(app, "b.txt"));
  });

  it("says why there is no drawing, and takes no option for a commit", async () => {
    await assert.rejects(draw({ id: "nope" }), { message: "no projection nope" });
    await assert.rejects(draw({ id: "packages", before: "gone" }), { message: "There is no commit, tag or branch gone here." });
    await assert.rejects(draw({ id: "packages", before: "--trust" }), /no commit, tag or branch --trust/);
    assert.doesNotMatch(readFileSync(log, "utf8"), /--trust/);
  });

  it("passes an old program by", async () => {
    const bin = join(home, ".local/bin");
    mkdirSync(bin, { recursive: true });
    symlinkSync(program, join(bin, "projections"));
    const PATH = [join(process.execPath, ".."), "/usr/bin", "/bin"].join(":");
    assert.deepEqual(await findProgram(runWith({ PATH })), { program: join(bin, "projections") });
    const old = await findProgram(runWith({ PATH, PROJECTIONS_VERSION: "0.4.0" }));
    assert.equal("old" in old && old.old, "0.4.0");
  });
});

it("tells pages apart by what they show, not by when they were drawn", () => {
  const page = (digest: string, more = {}) => factsIn(JSON.stringify({ digest, ...more })).same;
  assert.equal(page("1"), page("1", { at: "later" }));
  assert.notEqual(page("1"), page("2"));
});

it("shortens names that start the same, unless two end up equal", () => {
  const short = (...titles: string[]) => [...labelsOf(titles.map((title) => ({ id: title, title }))).values()];
  assert.deepEqual(short("Jobs: ci.yml", "Jobs: scan.yml", "API: core", "Packages"), ["ci.yml", "scan.yml", "API: core", "Packages"]);
  assert.deepEqual(short("A: core", "A: b", "B: core", "B: c"), ["A: core", "b", "B: core", "c"]);
});

it("compares versions by number", () => {
  assert.deepEqual(["0.15.0", "0.15.1", "0.100.0", "1.0.0", "0.14.9", "0.9.0"].map(isNewEnough), [true, true, true, true, false, false]);
});

it("keeps what the pane shows in the address", () => {
  for (const shown of [
    { look: "now" },
    { look: "branch", id: "a" },
    { look: { before: "feat/x", after: "v1.0" }, id: "a/b" },
    { look: { after: "main" } },
  ] as const)
    assert.deepEqual(parseShown(formatShown(shown)), shown);
  assert.equal(parseShown(["else"]), undefined);
  assert.equal(parseShown(["%"]), undefined);
});

it("hears only what a drawing can say", () => {
  const said = { protocol: "projections-embed", version: 1 };
  assert.deepEqual(heard({ ...said, type: "selection", label: "x" }), { kind: "selection", label: "x" });
  assert.deepEqual(heard({ ...said, type: "selection", label: { a: 1 } }), { kind: "selection", label: undefined });
  for (const other of [null, "ready", { type: "ready" }, { ...said, version: 2, type: "ready" }]) assert.equal(heard(other), undefined);
});

it("lets a drawing open a frame of its own in Safari", async () => {
  const { headers } = await emptyFrame({});
  const rules = headers?.["Content-Security-Policy"] ?? "";
  assert.match(rules, /frame-src blob:.*sandbox allow-scripts/);
  assert.doesNotMatch(rules, /frame-ancestors/);
});

it("leaves out a tip for the command line, but no real note", () => {
  const tip = "ci isn't adopted here; run projections adopt ci to keep it.";
  assert.match(additions([tip]), /ph-notices/);
  assert.doesNotMatch(additions([tip, "Both sides differ in how they were read."]), /ph-notices/);
});
