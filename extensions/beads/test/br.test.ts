import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { actorOf, nameOf, sessionIn } from "../src/actor.ts";
import { blockersOf, groupOf, readBeads } from "../src/br.ts";
import { briefOf } from "../src/brief.ts";
import { isOfBd, nearestBeadsFolder, readUnchanged } from "../src/folders.ts";
import { checkSum, environmentFrom } from "../src/program.ts";

describe("which part of the page a bead is in", () => {
  const group = (status: string, labels: string[] = [], { ready = false, blocked = false } = {}) =>
    groupOf({ id: "a", status, labels }, new Set(ready ? ["a"] : []), new Set(blocked ? ["a"] : []));
  it("asks a person only for what can go on", () => {
    assert.equal(group("open", ["human"], { ready: true }), "you");
    assert.equal(group("in_progress", ["human"]), "you");
    assert.equal(group("open", ["human"], { blocked: true }), "blocked");
    assert.equal(group("in_progress", ["human"], { blocked: true }), "you");
  });
  it("offers only what br calls ready", () => {
    assert.equal(group("open", [], { ready: true }), "ready");
    assert.equal(group("open"), "later");
    assert.equal(group("in_progress"), "working");
    assert.equal(group("deferred"), "later");
  });
});

it("knows the parts of an epic from what it waits for", () => {
  const link = (id: string, dependency_type: string) => ({ id, title: id, status: "open", dependency_type });
  const blocked = [
    { id: "epic", blocked_by: ["part:open", "before:in_progress"] },
    { id: "whole", blocked_by: ["part"] },
  ];
  const shown = [{ id: "epic", dependencies: [link("before", "blocks"), link("above", "parent-child")] }, { id: "whole" }];
  assert.deepEqual(
    [...blockersOf(blocked, shown)],
    [
      ["epic", ["before"]],
      ["whole", []],
    ],
  );
});

it("knows a chat of Pi by its name in br, and nobody else", () => {
  const session = "01a2c80a-7d16-723c-afa8-f03b0a6939b1";
  assert.equal(sessionIn(actorOf(session)), session);
  for (const other of ["yassin", `codex-${session}`, "pi-you"]) assert.equal(sessionIn(other), "");
  assert.deepEqual([actorOf(session), `claude-${session}`, "yassin", "pi-you"].map(nameOf), ["Pi", "Claude", "yassin", "pi-you"]);
});

it("reads who works on a bead from its assignee and its labels", async () => {
  const [one, two] = ["01a2c80a-7d16-723c-afa8-f03b0a6939b1", "01a2c81d-c56c-723c-afa9-23296a02456a"];
  const row = { id: "a", title: "A", status: "in_progress", priority: 2, issue_type: "task", updated_at: "" };
  const issues = [{ ...row, assignee: actorOf(one), labels: ["map", actorOf(two), actorOf(one)] }];
  const [bead] = await readBeads(async (_folder, [command, ...args]) => {
    if (command === "ready") return [];
    return { issues: command === "list" && !args.includes("--status=closed") ? issues : [] };
  }, "/a");
  assert.deepEqual([bead?.sessions, bead?.labels, bead?.group], [[one, two], ["map"], "working"]);
});

it("gives an agent as much of a bead as fits, never half a character", () => {
  const json = JSON.stringify([{ title: "T", status: "open", priority: 1, issue_type: "task", description: "één twee", acceptance_criteria: "Done" }]);
  const whole = briefOf(json, { bytes: 1000, lines: 100 });
  assert.equal(whole?.text, "## Description\n\néén twee\n\n## Acceptance criteria\n\nDone");
  assert.equal(whole?.cut, false);
  const cut = briefOf(json, { bytes: 17, lines: 100 });
  assert.deepEqual([cut?.text, cut?.cut], ["## Description\n\n", true]);
});

it("finds the beads above a project, and leaves those of bd alone", () => {
  const root = mkdtempSync(join(tmpdir(), "beads-"));
  try {
    mkdirSync(join(root, "repo/.beads"), { recursive: true });
    mkdirSync(join(root, "repo/packages/app"), { recursive: true });
    assert.equal(nearestBeadsFolder(join(root, "repo/packages/app")), join(root, "repo"));
    assert.equal(isOfBd(join(root, "repo")), false);
    writeFileSync(join(root, "repo/.beads/metadata.json"), '{"backend":"dolt"}');
    assert.equal(isOfBd(join(root, "repo")), true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

it("refuses a download that is not the release", () => {
  assert.throws(() => checkSum(new TextEncoder().encode("other"), "00"), /Nothing was installed/);
});

it("reads again when a bead changes during the read", async () => {
  let files = "old";
  const reads: string[] = [];
  const read = async () => {
    const seen = files;
    reads.push(seen);
    if (reads.length === 1) files = "new";
    return seen;
  };
  assert.deepEqual(await readUnchanged(async () => files, read), { stamp: "new", value: "new" });
  assert.deepEqual(reads, ["old", "new"]);
});

it("does not call beads that keep changing up to date", async () => {
  let stamp = 0;
  const { stamp: known } = await readUnchanged(
    async () => String(stamp),
    async () => stamp++,
  );
  assert.deepEqual([known, stamp], ["", 3]);
});

it("takes the proxy from the login shell or from the server, never from both", () => {
  const server = { HOME: "/me", PATH: "/bin", https_proxy: "http://old", NO_PROXY: "old.example" };
  const shell = new Map([["PATH", "/shell/bin"]]);
  assert.deepEqual(environmentFrom(shell, server), { ...server, PATH: "/shell/bin" });
  shell.set("HTTPS_PROXY", "http://new");
  assert.deepEqual(environmentFrom(shell, server), { HOME: "/me", PATH: "/shell/bin", HTTPS_PROXY: "http://new" });
});
