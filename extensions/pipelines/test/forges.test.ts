// What GitLab and GitHub answer, in the words of the page.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { describe, it } from "node:test";
import { clonesOf, remoteOf } from "../src/folders.ts";
import type { ForgeChange } from "../src/forge.ts";
import { github } from "../src/github.ts";
import { gitlab } from "../src/gitlab.ts";
import { endOfLog, linesOf } from "../src/log.ts";
import { addressOf, errorOfAnswer, SiteError, siteRequest } from "../src/request.ts";

/** Answers each call with the first of `answers` whose words are all in it, and keeps the calls. */
function standIn(...answers: [string, unknown][]) {
  const calls: string[] = [];
  const run = async (...asked: unknown[]) => {
    const call = asked.map((it) => (typeof it === "string" ? it : JSON.stringify(it))).join(" ");
    calls.push(call);
    const answer = answers.find(([words]) => words.split(" ").every((word) => call.includes(word)));
    assert.ok(answer, `no answer for ${call}`);
    return typeof answer[1] === "string" ? answer[1] : JSON.stringify(answer[1]);
  };
  return { run, calls };
}

const mergeRequest = {
  iid: "6",
  title: "Draft: Add a database",
  webUrl: "https://gitlab.example.com/a/b/-/merge_requests/6",
  draft: true,
  detailedMergeStatus: "NEED_REBASE",
  updatedAt: "2026-12-29T10:00:00Z",
  sourceBranch: "db",
  targetBranch: "main",
  diffHeadSha: "abc",
  project: { fullPath: "a/b" },
  author: { name: "Ann Example", username: "ann", bot: false },
  headPipeline: {
    id: "gid://gitlab/Ci::Pipeline/42",
    status: "FAILED",
    jobs: {
      nodes: [
        { name: "scan", allowFailure: true },
        { name: "build", allowFailure: false },
      ],
    },
  },
};

describe("GitLab", () => {
  it("reads your merge requests, with the job that counts", async () => {
    const bot = { ...mergeRequest, iid: "7", author: { name: "R", username: "team_renovate", bot: false }, headPipeline: null };
    const { run } = standIn([
      "graphql currentUser",
      { data: { currentUser: { authoredMergeRequests: { nodes: [mergeRequest] }, reviewRequestedMergeRequests: { nodes: [bot] } } } },
    ]);
    const { authored, review } = await gitlab("gitlab.example.com", run).mine(["a/b"]);
    const { number, title, merge, pipeline, state, failedJob, draft } = authored[0] as ForgeChange;
    assert.deepEqual(
      { number, title, merge, pipeline, state, failedJob, draft },
      { number: 6, title: "Add a database", merge: "rebase", pipeline: "42", state: "failed", failedJob: "build", draft: true },
    );
    assert.deepEqual([review[0]?.bot, review[0]?.state], [true, "none"]);
  });

  it("puts the jobs in their stages, and leaves apart what may fail", async () => {
    const job = { duration: 5, startedAt: null, stage: { name: "test" } };
    const jobs = [
      { ...job, id: "gid://gitlab/Ci::Build/1", name: "lint", status: "FAILED", allowFailure: true },
      { ...job, id: "gid://gitlab/Ci::Build/2", name: "unit", status: "RUNNING", allowFailure: false, duration: null },
    ];
    const { run } = standIn([
      "graphql Pipeline/42",
      {
        data: {
          project: {
            pipeline: {
              path: "/a/b/-/pipelines/42",
              startedAt: null,
              createdAt: "2026-12-29T10:00:00Z",
              stages: { nodes: [{ name: "test" }, { name: "deploy" }] },
              jobs: { nodes: jobs },
            },
          },
        },
      },
    ]);
    const { url, stages } = await gitlab("gitlab.example.com", run).pipeline("a/b", "42");
    assert.equal(url, "https://gitlab.example.com/a/b/-/pipelines/42");
    assert.deepEqual(
      stages.map(({ name, jobs }) => [name, jobs.map(({ id, state }) => [id, state])]),
      [
        [
          "test",
          [
            ["1", "allowed"],
            ["2", "running"],
          ],
        ],
      ],
    );
  });

  it("reads all runs of a busy project", async () => {
    const run = { id: "gid://gitlab/Ci::Pipeline/1", status: "SUCCESS", ref: "main", createdAt: "2026-12-29T10:00:00Z" };
    const project = (fullPath: string, count: number) => ({ fullPath, pipelines: { count, nodes: [run] } });
    const older = (from: number, count: number) =>
      Array.from({ length: count }, (_, at) => ({ id: from + at, status: "failed", ref: "main", created_at: "2026-12-20T10:00:00Z" }));
    const { run: tool } = standIn(
      ["graphql count", { data: { projects: { nodes: [project("a/busy", 207), project("a/calm", 1), { fullPath: "a/off", pipelines: null }] } } }],
      ["a%2Fbusy page=2", older(1000, 100)],
      ["a%2Fbusy page=3", older(2000, 7)],
    );
    const found: [string, number][] = [];
    await gitlab("gitlab.example.com", tool).history(["a/busy", "a/calm", "a/off"], 0, (repo, runs) => found.push([repo, runs.length]));
    assert.deepEqual(found, [
      ["a/busy", 1],
      ["a/calm", 1],
      ["a/off", 0],
      ["a/busy", 100],
      ["a/busy", 7],
    ]);
  });

  it("merges only the commit the page showed", async () => {
    const { run, calls } = standIn(["projects/a%2Fb/merge_requests/6/merge", {}]);
    await gitlab("gitlab.example.com", run).merge({ repo: "a/b", number: 6, head: "abc" } as ForgeChange);
    assert.match(calls[0] ?? "", /"method":"PUT","body":{"sha":"abc"}/);
  });
});

describe("GitHub", () => {
  const pullRequest = {
    number: 9,
    title: "Fix it",
    url: "https://github.com/a/b/pull/9",
    isDraft: false,
    mergeable: "MERGEABLE",
    mergeStateStatus: "CLEAN",
    reviewDecision: null,
    updatedAt: "2026-12-29T10:00:00Z",
    headRefName: "fix",
    baseRefName: "main",
    headRefOid: "f00",
    author: { __typename: "User", login: "ann" },
    repository: { nameWithOwner: "a/b", viewerPermission: "ADMIN" },
    reviewThreads: { nodes: [] },
    commits: { nodes: [{ commit: { statusCheckRollup: { state: "FAILURE", contexts: { nodes: [{ name: "check", conclusion: "FAILURE" }] } } } }] },
  };
  const mergeOf = async (change: object) => {
    const { run } = standIn(["graphql viewer", { data: { viewer: { pullRequests: { nodes: [{ ...pullRequest, ...change }] } }, search: { nodes: [] } } }]);
    return (await github(run).mine(["a/b"])).authored[0];
  };

  it("says what is in the way of a merge", async () => {
    const known = await mergeOf({});
    assert.deepEqual([known?.merge, known?.state, known?.failedJob, known?.pipeline], ["ready", "failed", "check", "f00"]);
    assert.equal((await mergeOf({ mergeable: "CONFLICTING" }))?.merge, "conflict");
    assert.equal((await mergeOf({ mergeStateStatus: "BEHIND" }))?.merge, "rebase");
    assert.equal((await mergeOf({ reviewThreads: { nodes: [{ isResolved: false }] } }))?.merge, "threads");
    assert.equal((await mergeOf({ repository: { nameWithOwner: "a/b", viewerPermission: "READ" } }))?.merge, "approval");
  });

  it("reads all runs of a busy project, and none where Actions is off", async () => {
    const run = { id: 1, status: "completed", conclusion: "success", head_sha: "f00", head_branch: "main", created_at: "2026-12-29T10:00:00Z" };
    const page = (count: number) => ({ total_count: 230, workflow_runs: Array.from({ length: count }, () => run) });
    const { run: tool, calls } = standIn(["per_page=1&", page(1)], ["&page=1", page(100)], ["&page=2", page(100)], ["&page=3", page(30)]);
    const found: number[] = [];
    await github(tool).history(["a/busy"], 0, (_repo, runs) => found.push(runs.length));
    assert.deepEqual([found.toSorted((a, b) => a - b), calls.length], [[30, 100, 100], 4]);
    const off = async () => {
      throw new SiteError("refused", "Not Found");
    };
    await github(off).history(["a/off"], 0, () => assert.fail("it has none"));
  });

  it("reruns only the workflows that failed, and only their newest run", async () => {
    const flow = {
      event: "push",
      head_sha: "f00",
      head_branch: "main",
      status: "completed",
      created_at: "2026-12-29T10:00:00Z",
      run_started_at: null,
      html_url: "",
    };
    const runs = [
      { ...flow, id: 3, name: "CI", conclusion: "failure" },
      { ...flow, id: 2, name: "Release", conclusion: "success" },
      { ...flow, id: 1, name: "Release", conclusion: "failure" },
    ];
    const { run, calls } = standIn(["runs?head_sha=f00", { workflow_runs: runs }], ["rerun-failed-jobs", ""]);
    await github(run).retry("a/b", "f00");
    assert.deepEqual(
      calls.filter((call) => call.includes("rerun")).map((call) => /runs\/(\d+)/.exec(call)?.[1]),
      ["3"],
    );
  });
});

describe("your computer", () => {
  it("knows where a remote is", () => {
    const place = { host: "gitlab.example.com", path: "group/sub/app" };
    for (const url of [
      "ssh://git@gitlab.example.com:2240/group/sub/app.git",
      "git@gitlab.example.com:group/sub/app.git",
      "https://ann:secret@gitlab.example.com/group/sub/app/",
      "https://gitlab.example.com/group/sub/app",
    ])
      assert.deepEqual(remoteOf(url), place, url);
    for (const url of ["/srv/app.git", "../app", "C:\\code\\app", "file:///srv/a/app.git"]) assert.equal(remoteOf(url), undefined, url);
  });

  it("finds the repositories of the projects of Pi, and none beside or in them", async (t) => {
    const root = mkdtempSync(join(tmpdir(), "pipelines-"));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const git = (folder: string, ...args: string[]) => execFileSync("git", ["-C", join(root, folder), ...args], { stdio: "ignore" });
    for (const path of ["app", "app/inner", "beside", "plain"]) {
      mkdirSync(join(root, path, "src"), { recursive: true });
      git(path, "init");
      if (path !== "plain") git(path, "remote", "add", "origin", `git@example.com:me/${path.replaceAll("/", "-")}.git`);
    }
    git("app", "remote", "add", "fork", "https://example.org/you/app");
    git("beside", "-c", "user.name=Ann", "-c", "user.email=ann@example.com", "commit", "--allow-empty", "--no-gpg-sign", "-m", "First");
    git("beside", "worktree", "add", join(root, "tree"));
    const found = async (...projects: string[]) =>
      (await clonesOf(projects.map((path) => join(root, path)))).map(({ folder, host, path }) => [relative(root, folder), host, path]);
    assert.deepEqual(await found("app", "plain", "gone"), [
      ["app", "example.com", "me/app"],
      ["app", "example.org", "you/app"],
    ]);
    // A folder in a repository, and a worktree.
    assert.deepEqual(await found("app/inner/src", "tree"), [
      ["app/inner/src", "example.com", "me/app-inner"],
      ["tree", "example.com", "me/beside"],
    ]);
  });
});

it("keeps the end of a log that says why", () => {
  const log = [
    "section_start:1:step\r\u001b[0Kbuild",
    "2026-12-29T14:15:23.123456Z 01O compiling",
    "10%\r50%\r100%",
    "\u001b[31mTypeError: no\u001b[0m",
    "Cleaning up project directory and file based variables",
    "ERROR: Job failed: exit code 1",
  ].join("\n");
  assert.equal(endOfLog(log), "\nbuild\ncompiling\n100%\nTypeError: no".trim());
});

it("tells a refusal of a site from a page that something before it sends", async () => {
  const why = (status: number, text: string) => errorOfAnswer(status, text).why;
  assert.equal(why(401, '{"message":"401 Unauthorized"}'), "signedOut");
  assert.equal(why(403, '{"message":"403 Forbidden"}'), "refused");
  assert.equal(why(403, "<!DOCTYPE html>"), "unreachable");
  assert.equal(why(503, '{"message":"busy"}'), "unreachable");
  // Not a refusal: a project would look as if it had no runs.
  assert.equal(why(403, '{"message":"API rate limit exceeded for user ID 1."}'), "unreachable");
  assert.deepEqual(
    ["gitlab.example.com", "github.com", "github.example.com"].map((host) => [addressOf(host, "user"), addressOf(host, "graphql")]),
    [
      ["https://gitlab.example.com/api/v4/user", "https://gitlab.example.com/api/graphql"],
      ["https://api.github.com/user", "https://api.github.com/graphql"],
      ["https://github.example.com/api/v3/user", "https://github.example.com/api/graphql"],
    ],
  );
  // Without a token nothing is asked at all.
  const ask = siteRequest(
    "gitlab.example.com",
    () => "",
    () => assert.fail("asked"),
  );
  await assert.rejects(ask("user"), { why: "signedOut" });
});

it("shows the part of a log that says what is wrong", () => {
  const log = [
    "2026-12-29 14:15:23 lib INFO Parsing group: error_codes",
    "14:15:24 0 errors, 3 failed over",
    "2026-12-29T14:15:25.123Z utils ERROR The group is not found",
    ...Array.from({ length: 9 }, (_, at) => `cleaning ${at}`),
  ].join("\n");
  const lines = linesOf(log);
  assert.equal(lines.length, 8);
  assert.deepEqual(
    lines.filter(({ bad }) => bad).map(({ text }) => text),
    ["utils ERROR The group is not found"],
  );
  // Not what was set up before the command that failed.
  assert.deepEqual(
    linesOf("$ cd .\n$ ruff check .\ntests/conftest.py\nFound 1 error.").map(({ text }) => text),
    ["$ ruff check .", "tests/conftest.py", "Found 1 error."],
  );
  assert.deepEqual(linesOf(""), []);
});
