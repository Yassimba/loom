import assert from "node:assert/strict";
import { test } from "node:test";
import type { RemoteSession, SharedPi } from "../contract.ts";
import { byProject, originIn, repoOf, withRepos } from "../repo.ts";

const INNER = "gitlab.example.com/1000188-inner/applications/inner";

test("every way to write one remote is one repository", () => {
  for (const url of [
    "ssh://git@gitlab.example.com:2240/1000188-inner/applications/inner.git",
    "git@gitlab.example.com:1000188-inner/applications/inner.git",
    "org-126759922@gitlab.example.com:/1000188-inner/applications/inner",
    "https://gitlab.example.com/1000188-inner/applications/inner",
    "https://GitLab.example.com/1000188-Inner/applications/inner.git/",
    " https://gitlab.example.com:8443/1000188-inner/applications/inner.git\n",
  ])
    assert.equal(repoOf(url), INNER, url);
});

test("a token in a remote never comes along", () => {
  for (const url of [
    "https://oauth2:glpat-secret@gitlab.example.com/a/b.git",
    "https://glpat-secret@gitlab.example.com/a/b.git",
    "https://gitlab.example.com/a/b.git?private_token=glpat-secret#glpat-secret",
    "me:glpat-secret@gitlab.example.com:a/b.git",
  ])
    assert.equal(repoOf(url), "gitlab.example.com/a/b", url);
});

test("a repository with a similar name is another one", () => {
  const ids = ["inner", "inner-poc", "inner-agents", "x/inner"].map((name) => repoOf(`git@gitlab.example.com:team/${name}.git`));
  assert.equal(new Set(ids).size, 4);
  assert.notEqual(repoOf("git@github.com:team/gitops.git"), repoOf("git@gitlab.com:team/gitops.git"));
});

test("a folder on someone's disk is no shared repository", () => {
  for (const url of ["", "/srv/git/inner.git", "../inner", "file:///srv/git/inner.git", "C:\\git\\inner", "C:/git/inner", "https://gitlab.example.com/"])
    assert.equal(repoOf(url), undefined, url);
});

test("origin is read from a git config, and no other remote", () => {
  const upstream = '[remote "upstream"]\n\turl = https://example.com/them/b.git\n';
  const origin = '[remote "origin"]\n\tfetch = +refs/heads/*:refs/remotes/origin/*\n\turl = git@example.com:me/b.git\n';
  assert.equal(originIn(`[core]\n\tbare = false\n${upstream}${origin}[branch "main"]\n\tremote = origin\n`), "git@example.com:me/b.git");
  assert.equal(originIn('[Remote "origin"]\r\n  URL = "https://example.com/a/b.git"\r\n'), "https://example.com/a/b.git");
  assert.equal(originIn(upstream), undefined);
});

const session = (id: string, project: string | null, repo: string | null = null): RemoteSession => ({
  session: id,
  name: id,
  project: project === null ? null : { id: project, name: project },
  touchedAt: Number(id) as RemoteSession["touchedAt"],
  attention: "none",
  repo,
});
const repos = (rows: RemoteSession[]) => rows.map(({ repo }) => repo);

test("a session whose folder says nothing has the one repository of its project", () => {
  const read = new Map([["1", "inner"]]);
  assert.deepEqual(repos(withRepos([session("1", "p"), session("2", "p"), session("3", "q")], read)), ["inner", "inner", null]);
});

test("a session is given no repository when its project has several, it has no project, or it is known to have none", () => {
  const read = new Map([
    ["1", "inner"],
    ["2", "loom"],
  ]);
  assert.deepEqual(repos(withRepos([session("1", "p"), session("2", "p"), session("3", "p")], read)), ["inner", "loom", null]);
  assert.deepEqual(repos(withRepos([session("1", null), session("3", null)], read)), ["inner", null]);
  assert.deepEqual(
    repos(
      withRepos(
        [session("1", "p"), session("3", "p")],
        new Map<string, string | null>([
          ["1", "inner"],
          ["3", null],
        ]),
      ),
    ),
    ["inner", null],
  );
});

const pi = (id: string, status: SharedPi["status"], sessions: RemoteSession[]): SharedPi => ({ pi: id, owner: id, status, sessions });
const under = (found: ReturnType<typeof byProject>, project: string) => found.under.find((each) => each.project === project)?.sessions;
const ids = (rows: readonly { session: string }[] = []) => rows.map(({ session }) => session);

test("sessions on a repository of yours stand under your project, from everyone, the newest first", () => {
  const found = byProject(
    [pi("orson", "online", [session("1", "x", "inner"), session("2", "y", "turbine")]), pi("rob", "offline", [session("3", null, "inner")])],
    { mine: "inner", again: "inner", empty: "loom" },
  );
  const inner = [
    ["3", "rob", true],
    ["1", "orson", false],
  ];
  for (const project of ["mine", "again"])
    assert.deepEqual(
      under(found, project)?.map(({ row, owner, away }) => [row.session, owner, away]),
      inner,
    );
  assert.equal(under(found, "empty"), undefined);
  assert.deepEqual(
    found.others.map(({ owner, sessions }) => [owner, ids(sessions)]),
    [["orson", ["2"]]],
  );
});

test("someone who shares nothing yet, or no repository of yours, stays where they were", () => {
  const pis = [pi("orson", "connecting", []), pi("rob", "online", [session("1", null)])];
  assert.deepEqual(byProject(pis, { mine: "inner" }).others, pis);
});

test("a session is given no repository beside one in its project that has no remote", () => {
  const read = new Map<string, string | null>([
    ["1", "inner"],
    ["2", null],
  ]);
  assert.deepEqual(repos(withRepos([session("1", "p"), session("2", "p"), session("3", "p")], read)), ["inner", null, null]);
});

test("another Pi can't stop this one with an endless address", () => {
  const from = performance.now();
  assert.equal(repoOf(`https://example.com/a${"/".repeat(200_000)}b`), undefined);
  assert.equal(originIn(`[remote "origin"]\nurl = a${" ".repeat(200_000)}"b"c\n`), undefined);
  assert.ok(performance.now() - from < 500);
});
