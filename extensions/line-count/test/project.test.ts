import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import type { Answer, Counts, Request } from "../src/tokei.ts";
import { repository, skip } from "./repository.ts";

describe("the lines of a project", { skip }, () => {
  const { top, repo, git, write, count: ask, remove } = repository();
  const count = (request: Request, cwd?: string) => ask(request, cwd) as Promise<Answer<Counts>>;
  const lines = (n: number) => "x = 1\n".repeat(n);

  before(() => {
    write("main.py", lines(1));
    write("src/app/a.py", lines(5));
    write("src/app/deep/b.py", lines(4));
    write("src/web/c.py", lines(3));
    write("src/vendor/lib.py", lines(100));
    write("src/web/api.generated.py", lines(50));
    write("package-lock.json", "{}\n");
    write(".github/ci.yml", "a: 1\n");
    write("LICENSE", "Free\n");
    write("docs/logo.png", "png");
    write("out/built.py", lines(9));
    write(".gitignore", "out/\n");
    git("add", ".");
    git("commit", "-qm", "one");
    write("gone.py", lines(1));
    git("add", ".");
    rmSync(join(repo, "gone.py"));
  });
  after(remove);

  test("tells what people wrote here from the rest", async () => {
    const { total, own, vendored_or_generated, languages } = await count({});
    assert.deepEqual([total.lines, own?.lines, vendored_or_generated?.lines, vendored_or_generated?.files], [165, 14, 151, 3]);
    assert.deepEqual(
      languages.map(({ language, lines }) => [language, lines]),
      [
        ["Python", 13],
        ["YAML", 1],
      ],
    );
  });

  test("counts what is asked by name as own, also vendored files", async () => {
    for (const paths of [["src/vendor"], [join(repo, "src/vendor")], ["src/web/api.generated.py"], ["package-lock.json"]]) {
      const { total, own, languages } = await count({ paths });
      assert.deepEqual([own, languages[0]?.lines], [undefined, total.lines], paths[0]);
    }
  });

  test("names every file tokei can't read, but no ignored, excluded or deleted ones", async () => {
    const missed = async (request: Request) => (await count(request)).uncounted?.kinds.map(({ kind, files }) => `${files} ${kind}`);
    assert.deepEqual(await missed({}), ["1 .gitignore", "1 .png", "1 LICENSE"]);
    assert.deepEqual(await missed({ exclude: ["*.png", "/LICENSE"] }), ["1 .gitignore"]);
    assert.deepEqual(await missed({ paths: ["docs"] }), ["1 .png"]);
    assert.deepEqual(await missed({ paths: ["docs", "LICENSE"], exclude: ["docs/logo.png"] }), ["1 docs", "1 LICENSE"]);
  });

  test("breaks down over folders that add up, and that work as paths", async () => {
    const { own, folders = [], largest } = await count({ detailed: true });
    const short = (some: typeof folders) => some.map(({ folder, files, lines }) => [folder, files, lines]);
    assert.deepEqual(short(folders), [
      ["src", 3, 12],
      ["./ (files directly in it)", 1, 1],
      [".github", 1, 1],
    ]);
    assert.equal(
      folders.reduce((sum, { lines }) => sum + lines, 0),
      own?.lines,
    );
    assert.deepEqual(largest?.[0], { file: "src/app/a.py", lines: 5, code: 5, comments: 0, blanks: 0 });
    assert.deepEqual(short((await count({ detailed: true, paths: ["src"] })).folders ?? []), [
      ["src/app", 2, 9],
      ["src/web", 1, 3],
    ]);
    assert.deepEqual((await count({})).folders, undefined);
  });

  test("puts the smallest of many folders together, and the rarest kinds", async (t) => {
    t.after(() => rmSync(join(repo, "many"), { recursive: true, force: true }));
    for (let n = 1; n <= 40; n++) write(`many/f${n}/a.py`, lines(n));
    for (let n = 1; n <= 10; n++) write(`many/a.x${n}`, "?");
    const { total, folders = [], uncounted } = await count({ detailed: true, paths: ["many"] });
    assert.deepEqual([uncounted?.files, uncounted?.kinds.at(-1)], [10, { kind: "(other kinds)", files: 2 }]);
    assert.deepEqual([folders.length, folders[0]?.folder, folders.at(-1)?.folder, folders.at(-1)?.lines], [31, "many/f40", "(10 smaller folders)", 55]);
    assert.equal(
      folders.reduce((sum, { lines }) => sum + lines, 0),
      total.lines,
    );
  });

  test("follows the marks in .gitattributes", async (t) => {
    t.after(() => rmSync(join(repo, ".gitattributes")));
    write(".gitattributes", "src/app/** linguist-vendored\nsrc/vendor/** -linguist-vendored\n");
    assert.deepEqual((await count({ paths: ["src"] })).own?.lines, 103);
    const { vendored_or_generated } = await ask({ since: "HEAD" });
    assert.equal(vendored_or_generated, undefined);
    t.after(() => git("checkout", "-q", "src"));
    write("src/app/a.py", lines(7));
    write("package-lock.json", '{\n"a": 1 }\n');
    t.after(() => git("checkout", "-q", "package-lock.json"));
    const changed = (await ask({ since: "HEAD" })) as { vendored_or_generated?: { files: number; added: number } };
    assert.deepEqual([changed.vendored_or_generated?.files, changed.vendored_or_generated?.added], [2, 4]);
  });

  test("counts outside git too, and a file once", async () => {
    git("clone", "-q", ".", join(top, "plain"));
    rmSync(join(top, "plain/.git"), { recursive: true, force: true });
    const { total, uncounted } = await count({ paths: ["src/app", "src/app/a.py", "./src"] }, join(top, "plain"));
    assert.deepEqual([total.files, total.lines, uncounted], [5, 162, undefined]);
  });
});
