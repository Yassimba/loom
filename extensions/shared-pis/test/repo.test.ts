import assert from "node:assert/strict";
import { test } from "node:test";
import type { RemoteSession, SharedPi } from "../contract.ts";
import { byProject, originIn, repoOf, withRepos } from "../repo.ts";

const SHOP = "gitlab.example.com/12-shop/applications/shop";

test("every way to write one remote is one repository", () => {
  for (const url of [
    "ssh://git@gitlab.example.com:2240/12-shop/applications/shop.git",
    "git@gitlab.example.com:12-shop/applications/shop.git",
    "org-1234567@gitlab.example.com:/12-shop/applications/shop",
    "https://gitlab.example.com/12-shop/applications/shop",
    "https://GitLab.example.com/12-Shop/applications/shop.git/",
    " https://gitlab.example.com:8443/12-shop/applications/shop.git\n",
  ])
    assert.equal(repoOf(url), SHOP, url);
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
  const ids = ["shop", "shop-poc", "shop-agents", "x/shop"].map((name) => repoOf(`git@gitlab.example.com:team/${name}.git`));
  assert.equal(new Set(ids).size, 4);
  assert.notEqual(repoOf("git@github.com:team/deploy.git"), repoOf("git@gitlab.com:team/deploy.git"));
});

test("a folder on someone's disk is no shared repository", () => {
  for (const url of ["", "/srv/git/shop.git", "../shop", "file:///srv/git/shop.git", "C:\\git\\shop", "C:/git/shop", "https://gitlab.example.com/"])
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
  const read = new Map([["1", "shop"]]);
  assert.deepEqual(repos(withRepos([session("1", "p"), session("2", "p"), session("3", "q")], read)), ["shop", "shop", null]);
});

test("a session is given no repository when its project has several, it has no project, or it is known to have none", () => {
  const read = new Map([
    ["1", "shop"],
    ["2", "loom"],
  ]);
  assert.deepEqual(repos(withRepos([session("1", "p"), session("2", "p"), session("3", "p")], read)), ["shop", "loom", null]);
  assert.deepEqual(repos(withRepos([session("1", null), session("3", null)], read)), ["shop", null]);
  assert.deepEqual(
    repos(
      withRepos(
        [session("1", "p"), session("3", "p")],
        new Map<string, string | null>([
          ["1", "shop"],
          ["3", null],
        ]),
      ),
    ),
    ["shop", null],
  );
});

const pi = (id: string, status: SharedPi["status"], sessions: RemoteSession[]): SharedPi => ({ pi: id, owner: id, status, sessions });
const under = (found: ReturnType<typeof byProject>, project: string) => found.under.find((each) => each.project === project)?.sessions;
const ids = (rows: readonly { session: string }[] = []) => rows.map(({ session }) => session);

test("sessions on a repository of yours stand under your project, from everyone, the newest first", () => {
  const found = byProject([pi("orson", "online", [session("1", "x", "shop"), session("2", "y", "mill")]), pi("rob", "offline", [session("3", null, "shop")])], {
    mine: "shop",
    again: "shop",
    empty: "loom",
  });
  const shop = [
    ["3", "rob", true],
    ["1", "orson", false],
  ];
  for (const project of ["mine", "again"])
    assert.deepEqual(
      under(found, project)?.map(({ row, owner, away }) => [row.session, owner, away]),
      shop,
    );
  assert.equal(under(found, "empty"), undefined);
  assert.deepEqual(
    found.others.map(({ owner, sessions }) => [owner, ids(sessions)]),
    [["orson", ["2"]]],
  );
});

test("someone who shares nothing yet, or no repository of yours, stays where they were", () => {
  const pis = [pi("orson", "connecting", []), pi("rob", "online", [session("1", null)])];
  assert.deepEqual(byProject(pis, { mine: "shop" }).others, pis);
});

test("a session is given no repository beside one in its project that has no remote", () => {
  const read = new Map<string, string | null>([
    ["1", "shop"],
    ["2", null],
  ]);
  assert.deepEqual(repos(withRepos([session("1", "p"), session("2", "p"), session("3", "p")], read)), ["shop", null, null]);
});

test("another Pi can't stop this one with an endless address", () => {
  const from = performance.now();
  assert.equal(repoOf(`https://example.com/a${"/".repeat(200_000)}b`), undefined);
  assert.equal(originIn(`[remote "origin"]\nurl = a${" ".repeat(200_000)}"b"c\n`), undefined);
  assert.ok(performance.now() - from < 500);
});
