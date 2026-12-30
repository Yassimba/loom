import assert from "node:assert/strict";
import { readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import type { Answer, Change, Request } from "../src/tokei.ts";
import { repository, skip } from "./repository.ts";

describe("lines changed since a commit", { skip }, () => {
  const { top, repo, temp, git, write, count: ask, remove } = repository();
  const count = (request: Request & { since: string }, cwd?: string) => ask(request, cwd) as Promise<Answer<Change>>;
  /** Files, lines added and lines removed. */
  const changed = async (request: Request & { since: string }, cwd?: string) => {
    const { files, added, removed } = (await count(request, cwd)).total;
    return [files, added, removed];
  };

  before(() => {
    write("src/edited.rs", "// Old.\nfn a() {}\nfn b() {}\n");
    write("src/gone.py", "x = 1\ny = 2\n");
    write("src/same.rs", "fn same() {}\n");
    write("LICENSE", "Free\n");
    write(".gitignore", "out/\n");
    git("add", ".");
    git("commit", "-qm", "one");
    git("checkout", "-qb", "work");
    write("src/edited.rs", "// New.\nfn a() {}\nfn b() {}\n\nfn c() {}\n");
    git("commit", "-qam", "two");
    // `main` goes on: that is no change of this branch.
    git("checkout", "-q", "main");
    write("later.rs", "fn later() {}\n");
    git("add", ".");
    git("commit", "-qm", "three");
    git("checkout", "-q", "work");
    git("rm", "-q", "src/gone.py");
    write("src/[id] new.test.ts", "const a = 1;\nconst b = 2;\n");
    write("out/built.js", "1;\n");
    write("LICENSE", "Freer\n");
  });
  after(remove);

  test("counts edits, deleted and new files since the branch began", async () => {
    const status = git("status", "--porcelain");
    const { since, folders, largest, ...counted } = await count({ since: "main", detailed: true });
    assert.equal(since, `${git("merge-base", "main", "work").slice(0, 9)}, where the current branch left main`);
    assert.deepEqual(counted, {
      paths: ["."],
      total: { files: 3, added: 5, removed: 3, net: { lines: 2, code: 1, comments: 0, blanks: 1 } },
      languages: [
        { language: "Rust", files: 1, added: 3, removed: 1, net: { lines: 2, code: 1, comments: 0, blanks: 1 } },
        { language: "Python", files: 1, added: 0, removed: 2, net: { lines: -2, code: -2, comments: 0, blanks: 0 } },
        { language: "TypeScript", files: 1, added: 2, removed: 0, net: { lines: 2, code: 2, comments: 0, blanks: 0 } },
      ],
      uncounted: { files: 1, kinds: [{ kind: "LICENSE", files: 1 }] },
    });
    assert.deepEqual(folders, [{ folder: "src/ (files directly in it)", ...counted.total }]);
    assert.deepEqual(
      largest?.map(({ file }) => file),
      ["src/edited.rs", "src/[id] new.test.ts", "src/gone.py"],
    );
    assert.deepEqual([git("status", "--porcelain"), readdirSync(temp)], [status, []]);
  });

  test("counts only the uncommitted work since HEAD", async () => {
    assert.deepEqual(await changed({ since: "HEAD" }), [2, 2, 2]);
  });

  test("keeps to the paths and patterns given, also from a folder in the repository", async () => {
    assert.deepEqual(await changed({ since: "main", exclude: ["*.test.ts", "/src/gone.py"] }), [1, 3, 1]);
    assert.deepEqual(await changed({ since: "main", exclude: ["src/"] }), [0, 0, 0]);
    assert.deepEqual(await changed({ since: "main", paths: ["[id] new.test.ts"] }, join(repo, "src")), [1, 2, 0]);
    assert.deepEqual(await changed({ since: "main", paths: [join(repo, "src")] }), [3, 5, 3]);
  });

  test("counts more files than fit in one command of Windows", async (t) => {
    t.after(() => rmSync(join(repo, "many"), { recursive: true, force: true }));
    for (let n = 0; n < 400; n++) write(`many/${"long-name-".repeat(8)}${n}.rs`, "fn a() {}\n");
    assert.deepEqual(await changed({ since: "HEAD", paths: ["many"] }), [400, 400, 0]);
  });

  test("works in a worktree", async () => {
    git("worktree", "add", "-q", "--detach", join(top, "tree"), "work");
    assert.deepEqual(await changed({ since: "main" }, join(top, "tree")), [1, 3, 1]);
  });

  test("names files from the working folder, so that they work as paths", async () => {
    const { largest = [] } = await count({ since: "main", detailed: true }, join(repo, "src"));
    assert.deepEqual(
      largest.map(({ file }) => file),
      ["edited.rs", "[id] new.test.ts", "gone.py"],
    );
    assert.deepEqual(await changed({ since: "main", paths: [] }, join(repo, "src")), [3, 5, 3]);
    const up = await count({ since: "main", paths: [".."] }, join(repo, "src"));
    assert.deepEqual(up.uncounted?.kinds, [{ kind: "LICENSE", files: 1 }]);
  });

  test("tells no change from a mistake, and says what to do", async () => {
    assert.deepEqual(await changed({ since: "HEAD", paths: ["src/same.rs"] }), [0, 0, 0]);
    assert.deepEqual(await changed({ since: "HEAD", paths: ["src/gone.py"] }), [1, 0, 2]);
    await assert.rejects(count({ since: "main", paths: ["scr"] }), /^Error: path_not_found: .*"scr"/);
    await assert.rejects(count({ since: "main", paths: [top] }), /^Error: path_outside_repository: /);
    for (const since of ["nope", "--all"]) await assert.rejects(count({ since }), /^Error: unknown_commit: .*git branch --all/);
    await assert.rejects(count({ since: "main" }, top), /^Error: not_a_repository: .*Leave out `since`/s);
  });
});
