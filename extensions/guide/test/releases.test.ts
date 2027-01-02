import assert from "node:assert/strict";
import { it } from "node:test";
import type { Artifact } from "@earendil-works/pi-roam/v1";
import { filesOf, isNewer } from "../src/releases.ts";

const git = (url: string, ref: object) => ({ kind: "git", url, ref, commit: "0".repeat(40) }) as Artifact;

it("knows which version is newer", () => {
  assert.ok(isNewer("3.10.0", "3.9.9"));
  assert.ok(isNewer("4.0.0", "3.20.0"));
  assert.ok(!isNewer("3.20.0", "3.20.0"));
  assert.ok(!isNewer("3.9.0", "3.20.0"));
});

it("looks at the branch that Pi follows, and nowhere for a folder or a fixed version", () => {
  const url = "https://github.com/Yassimba/loom";
  assert.equal(filesOf(git(url, { kind: "head" })), "https://raw.githubusercontent.com/Yassimba/loom/HEAD");
  assert.equal(filesOf(git(`${url}.git`, { kind: "branch", name: "a/b" })), "https://raw.githubusercontent.com/Yassimba/loom/refs/heads/a/b");
  assert.equal(filesOf(git(url, { kind: "tag", name: "v1" })), undefined);
  assert.equal(filesOf(git("https://gitlab.com/a/b", { kind: "head" })), undefined);
  assert.equal(filesOf({ kind: "dir", path: "/loom" } as Artifact), undefined);
});
