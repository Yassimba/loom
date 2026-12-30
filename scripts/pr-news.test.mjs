import assert from "node:assert";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { githubNews, gitlabNews } from "../skills/release/scripts/pr-news.mjs";

const pull = (over = {}) => ({
  state: "OPEN",
  mergeable: "MERGEABLE",
  headRefOid: "0123456789ab",
  baseRefName: "main",
  comments: { nodes: [] },
  reviews: { nodes: [] },
  reviewThreads: { nodes: [] },
  ...over,
});
const said = (body, url = "u", login = "ann") => ({ body, url, author: { login } });
const pass = { name: "test", bucket: "pass", link: "l" };

test("GitHub: running or missing checks are no news, finished ones are", () => {
  assert.deepEqual(githubNews(pull(), []), []);
  assert.deepEqual(githubNews(pull(), [pass, { ...pass, bucket: "pending" }]), []);
  assert.deepEqual(githubNews(pull(), [pass, { ...pass, bucket: "skipping" }]), ["all checks pass at 01234567"]);
  assert.deepEqual(githubNews(pull(), [pass, { name: "lint", bucket: "fail", link: "job/2" }]), ['failed check "lint": job/2']);
});

test("GitHub: a conflict is news, and hides that checks pass", () => {
  assert.deepEqual(githubNews(pull({ mergeable: "CONFLICTING" }), [pass]), ["conflict with main at 01234567"]);
});

test("GitHub: what people say is news until it is resolved or the agent answered", () => {
  const thread = (isResolved, body) => ({ isResolved, path: "a.ts", line: 3, comments: { nodes: [said(body, "t")] } });
  const request = pull({
    comments: { nodes: [said("Why?", "c1"), said("Because. <!-- agent -->", "c2"), { ...said("Bye", "c3"), author: null }] },
    reviews: {
      nodes: [
        { ...said("", "r1"), state: "APPROVED" },
        { ...said("", "r2"), state: "COMMENTED" },
        { ...said("No", "r3"), state: "CHANGES_REQUESTED" },
      ],
    },
    reviewThreads: { nodes: [thread(false, "Rename"), thread(true, "Rename"), thread(false, "Done <!-- agent -->")] },
  });
  assert.deepEqual(githubNews(request, []), [
    "review, approved, by ann: r1",
    "review, changes requested, by ann: r3",
    "open thread on a.ts:3, last by ann: t",
    "comment by ann: c1",
    "comment by ghost: c3",
  ]);
});

test("a request that is over says only that", () => {
  assert.deepEqual(githubNews(pull({ state: "MERGED", mergeable: "UNKNOWN" }), []), ["merged"]);
  assert.deepEqual(gitlabNews({ state: "closed" }, []), ["closed"]);
});

test("GitLab: the pipeline, conflicts and open threads", () => {
  const request = { state: "opened", sha: "0123456789ab", target_branch: "main", has_conflicts: false, web_url: "mr", head_pipeline: { status: "success" } };
  const note = (over) => ({ id: 7, body: "Why?", system: false, resolvable: true, resolved: false, author: { username: "ann" }, ...over });
  assert.deepEqual(gitlabNews({ ...request, head_pipeline: null }, []), []);
  assert.deepEqual(gitlabNews(request, []), ["all checks pass at 01234567"]);
  assert.deepEqual(gitlabNews({ ...request, has_conflicts: true, head_pipeline: { status: "failed", web_url: "p" } }, []), [
    "conflict with main at 01234567",
    "failed pipeline: p",
  ]);
  const talk = [
    { notes: [note({ position: { new_path: "a.ts", new_line: 3 } }), note({ system: true })] },
    { notes: [note({ resolved: true })] },
    { notes: [note({}), note({ body: "Done <!-- agent -->" })] },
    { notes: [note({ system: true, body: "added 1 commit" })] },
  ];
  assert.deepEqual(gitlabNews({ ...request, head_pipeline: { status: "running" } }, talk), ["open thread on a.ts:3, last by ann: mr#note_7"]);
});

test("runs through a symlinked skill folder", (t) => {
  const folder = mkdtempSync(join(tmpdir(), "pr-news-"));
  t.after(() => rmSync(folder, { recursive: true }));
  symlinkSync(resolve("skills/release"), join(folder, "release"), "junction");
  const { status, stderr } = spawnSync(process.execPath, [join(folder, "release/scripts/pr-news.mjs"), "https://example.com/x"], { encoding: "utf8" });
  assert.equal(status, 2);
  assert.match(stderr, /not the address of a pull or merge request/);
});
