// Which files come first, how a patch is read, and which change a card shows.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/pi-roam/v1";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import { createTwoFilesPatch } from "diff";
import { type Review, readChange } from "../changes.ts";
import { pathsFromGit, treeOf } from "../src/file-tree.ts";
import { hoverText, languageOf, placesIn } from "../src/language-servers.ts";
import { explainPrompt, orderFrom, orderPrompt } from "../src/prompts.ts";
import { byImportance, byName, byOrder, isMuted, rankOf } from "../src/rank.ts";
import {
  changedParts,
  diffTextOf,
  fingerprintOf,
  foldUnchanged,
  hasMixedLineEndings,
  indentOf,
  lineSpan,
  oldTextOf,
  type Row,
  rowsOfFile,
  rowsOfPatch,
  sideBySide,
} from "../src/rows.ts";
import { changedSymbols, hasSymbols } from "../src/symbols.ts";
import { placeOf, rowOfPlace, threadsOf } from "../src/threads.ts";

describe("importance", () => {
  const file = (path: string, additions: number, status = "modified") => ({ path, additions, deletions: 0, status });

  it("knows a file by its path", () => {
    const ranks = {
      source: ["src/auth.ts", "contest.py", "src/latest/protest.go", "builder/build.rs", "src/map.ts", "src/regen.ts"],
      docs: ["README.md", "docs/a.rst", "LICENSE"],
      config: ["package.json", ".gitignore", ".github/workflows/ci.yml", "Dockerfile", "vite.config.ts"],
      test: ["src/auth.test.ts", "tests/login.py", "test_login.py", "pkg/auth_test.go"],
      generated: [
        "package-lock.json",
        "Cargo.lock",
        "uv.lock",
        "vendor/x/y.js",
        "a/__snapshots__/b.snap",
        "api.min.js",
        "proto/user_pb2.py",
        "api.pb.go",
        "src/__generated__/a.ts",
        "src/routeTree.gen.ts",
      ],
    };
    for (const [rank, paths] of Object.entries(ranks)) for (const path of paths) assert.equal(rankOf(path), rank, path);
    const muted = (path: string, status = "modified") => isMuted({ path, status });
    assert.ok(muted("package-lock.json") && muted("a.test.ts") && muted("README.md") && !muted("a.json"));
    assert.ok(muted("a.ts", "deleted"));
  });

  it("puts the folder with the most important file first, and the largest change first in it", () => {
    const files = [file("test/a.test.ts", 90), file("package-lock.json", 900), file("src/a.ts", 1), file("src/b.ts", 9), file("package.json", 1)];
    assert.deepEqual(
      byImportance(files).map(({ folder, files }) => [folder, files.map(({ path }) => path)]),
      [
        ["src", ["src/b.ts", "src/a.ts"]],
        ["", ["package.json", "package-lock.json"]],
        ["test", ["test/a.test.ts"]],
      ],
    );
    assert.deepEqual(
      byName(files).map(({ folder }) => folder),
      ["", "src", "test"],
    );
  });

  it("follows the order of an agent, and puts what that lacks last", () => {
    const files = [file("a.ts", 1), file("gone.ts", 90, "deleted"), file("b.ts", 1), file("c.ts", 1)];
    const order = { paths: ["c.ts", "x.ts", "a.ts"], muted: ["a.ts"] };
    assert.deepEqual(
      byOrder(files, order).map(({ path }) => path),
      ["c.ts", "a.ts", "b.ts", "gone.ts"],
    );
    assert.deepEqual(
      files.map((each) => isMuted(each, order)),
      [true, true, false, false],
    );
  });
});

const PATCH = `diff --git a/src/a.ts b/src/a.ts
index 111..222 100644
--- a/src/a.ts
+++ b/src/a.ts
@@ -10,3 +10,4 @@ function login() {
 const a = 1;
-const b = 2;
+const b = 3;
+const c = 4;
 }
\\ No newline at end of file
`;

describe("a patch", () => {
  it("becomes lines with the numbers of both sides", () => {
    const { rows, old, new: now } = rowsOfPatch(PATCH);
    assert.deepEqual(rows, [
      { kind: "gap", section: "function login() {", text: "" },
      { kind: "line", change: "same", text: "const a = 1;", old: 10, new: 10, codeIndex: 0 },
      { kind: "line", change: "remove", text: "const b = 2;", old: 11, codeIndex: 1, other: "const b = 3;" },
      { kind: "line", change: "add", text: "const b = 3;", new: 11, codeIndex: 1, other: "const b = 2;" },
      { kind: "line", change: "add", text: "const c = 4;", new: 12, codeIndex: 2 },
      { kind: "line", change: "same", text: "}", old: 12, new: 13, codeIndex: 3 },
    ]);
    assert.equal(old, "const a = 1;\nconst b = 2;\n}");
    assert.equal(now, "const a = 1;\nconst b = 3;\nconst c = 4;\n}");
  });

  it("has no lines when only a name or a binary file changed", () => {
    const head = "diff --git a/x b/y\nsimilarity index 100%\nrename from x\nrename to y\n";
    assert.deepEqual(rowsOfPatch(head).rows, []);
    assert.deepEqual(rowsOfPatch("diff --git a/x.png b/x.png\nindex 1..2 100644\nBinary files a/x.png and b/x.png differ\n").rows, []);
  });

  it("names the lines someone picked, and writes them as a diff", () => {
    const { rows } = rowsOfPatch(PATCH);
    assert.deepEqual(lineSpan(rows.slice(3, 5)), [11, 12]);
    assert.deepEqual(lineSpan(rows.slice(5)), [13, 13]);
    assert.equal(lineSpan(rows.slice(2, 3)), undefined);
    assert.equal(diffTextOf(rows.slice(1, 4)), " const a = 1;\n-const b = 2;\n+const b = 3;");
  });

  it("marks the words that changed in a line, unless nearly all did", () => {
    const parts = (change: "add" | "remove", text: string, other: string) =>
      changedParts({ kind: "line", change, text, other, codeIndex: 0 }).map(([from, to]) => text.slice(from, to));
    assert.deepEqual(parts("add", "return hash(name, password);", "return name;"), ["hash(", ", password)"]);
    assert.deepEqual(parts("remove", "return a + b;", "return a * b;"), ["+"]);
    assert.deepEqual(parts("add", "import x from 'y';", "const people = 3 + 4"), []);
  });

  it("folds what is far from a change", () => {
    const same = (count: number) => Array.from({ length: count }, (): Row => ({ kind: "line", change: "same", text: "", codeIndex: 0 }));
    const rows: Row[] = [...same(9), { kind: "line", change: "add", text: "", codeIndex: 0 }, ...same(9)];
    assert.deepEqual(
      foldUnchanged(rows, 1).map((row) => (row.kind === "gap" ? "gap" : row.change)),
      ["gap", "same", "add", "same", "gap"],
    );
    assert.equal(foldUnchanged(rows.slice(7), 1)[0]?.kind, "line");
  });
});

const OLD = `import { a } from "a";

/** Adds. */
export function add(x: number) {
  return x + 1;
}
export class People {
  name = "x";
  find(id: string) {
    return id;
  }
  gone() {}
}
const keep = 1;
`;
const NEW = `import { b } from "b";

/** Adds two. */
export function add(x: number) {
  return x + 1;
}
export class People {
  name = "x";
  find(id: string, all: boolean) {
    return id;
  }
  #fresh = () => 1;
}
const keep = 1;
export const twice = (x: number) => x * 2;
type Id = string;
`;

/** A patch of the whole file, as git writes one with all its context. */
const whole = (before: string, after: string) => {
  const lines = createTwoFilesPatch("a/a", "b/a", before, after, "", "", { context: 9999 });
  return rowsOfPatch(lines.slice(lines.indexOf("---")));
};

describe("symbols", () => {
  it("names what changed, member by member, and keeps the other lines apart", () => {
    const changes = changedSymbols("src/a.ts", whole(OLD, NEW));
    assert.deepEqual(
      changes.map(({ name, parameters, kind, change }) => [change, kind, name + parameters]),
      [
        ["changed", "function", "add(x: number)"],
        ["changed", "function", "People.find(id: string, all: boolean)"],
        ["added", "function", "People.#fresh()"],
        ["removed", "function", "People.gone()"],
        ["added", "function", "twice(x: number)"],
        ["added", "type", "Id"],
        ["changed", "rest", ""],
      ],
    );
    assert.equal(
      diffTextOf(changes.find(({ kind }) => kind === "rest")?.rows.filter((row) => row.kind === "line" && row.change !== "same") ?? []),
      `-import { a } from "a";\n+import { b } from "b";`,
    );
    const total = (side: "additions" | "deletions") => changes.reduce((sum, each) => sum + each[side], 0);
    const all = whole(OLD, NEW).rows.filter((row) => row.kind === "line");
    assert.equal(total("additions"), all.filter(({ change }) => change === "add").length);
    assert.equal(total("deletions"), all.filter(({ change }) => change === "remove").length);
  });

  it("tells overloads apart, and reads code that does not parse", () => {
    const overloads = "function f(a: string): void;\nfunction f(a: number): void;\n";
    assert.deepEqual(
      changedSymbols("a.ts", whole(overloads, overloads.replace("number", "boolean"))).map(({ id }) => id),
      ["f 2"],
    );
    assert.equal(changedSymbols("a.ts", whole("", "function f( {\n  }}}\n"))[0]?.additions, 2);
  });

  it("shows where lines of another symbol stood between its own", () => {
    const text = (one: string, two: string) => `import { ${one} } from "x";\n\nfunction a() {\n  return ${two};\n}\n\nrun(${one});\n`;
    const code = rowsOfPatch(createTwoFilesPatch("a.ts", "a.ts", text("x", "1"), text("y", "2"), "", "", { context: 1000 }));
    const rest = changedSymbols("a.ts", code).find(({ kind }) => kind === "rest");
    assert.deepEqual(
      rest?.rows.map((row) => (row.kind === "gap" ? "gap" : row.change)),
      ["remove", "add", "same", "gap", "same", "remove", "add"],
    );
  });

  it("knows only JavaScript and TypeScript", () => {
    assert.equal(hasSymbols("src/a.constructor"), false);
    assert.ok(hasSymbols("a.tsx") && hasSymbols("a.mjs") && !hasSymbols("a.py"));
    assert.deepEqual(changedSymbols("a.py", whole("", "x = 1\n")), []);
  });
});

describe("a part of a file", () => {
  it("keeps the numbers of its lines", () => {
    assert.deepEqual(
      rowsOfFile("a\nb\nc\n", 2, 9).rows.map((row) => row.kind === "line" && [row.new, row.text, row.codeIndex]),
      [
        [2, "b", 1],
        [3, "c", 2],
      ],
    );
    assert.deepEqual(rowsOfFile("a\n", 5).rows, []);
    assert.equal(rowsOfFile("a\nb").rows.length, 2);
    assert.equal(rowsOfFile("a\nb\n", 2, 1).rows.length, 1);
  });
});

const file = (path: string, previous?: string) => ({
  path,
  status: "modified" as const,
  additions: 1,
  deletions: 0,
  binary: false,
  ...(previous && { previous }),
});
const commit = (revision: string) => ({
  revision,
  kind: "commit" as const,
  short: revision.slice(0, 7),
  title: `Commit ${revision}`,
  author: "a",
  codeIndex: 0,
});
const WORKING = { ...commit("working"), kind: "working" as const, short: "" };
/** A repository whose ranges changed these files. */
const review = (
  ranges: Record<string, string[]>,
  { base = true, folders = {} as Record<string, string[]>, revisions = [WORKING, commit("bbb222"), commit("aaa111")] } = {},
) =>
  ({
    stack: async () => ({
      kind: "repository",
      stack: { root: "/app", backend: "git", branch: "x", base: base ? { name: "main", revision: "000" } : null, revisions, cut: false },
    }),
    files: async ({ range, folder }: Parameters<Review["files"]>[0]) => ({
      files: (folder ? (folders[folder] ?? []) : (ranges[`${range.from}..${range.to}`] ?? [])).map((path) =>
        file(path, path === "src/new.ts" ? "src/old.ts" : undefined),
      ),
      folders: Object.entries(folders).map(([path, { length }]) => ({ path, files: length })),
      cut: false,
    }),
    patch: async ({ range, path, previous }: Parameters<Review["patch"]>[0]) => ({ text: `${range.from}..${range.to} ${previous ?? ""}>${path}`, cut: false }),
  }) as unknown as Review;
const at = { machine: "m", folder: "/app/web" } as unknown as Location;
const shown = async (from: Review, path: string, commit?: string) => {
  const change = await readChange(from, at, path, commit, ctx);
  return change.kind === "changed" ? `${change.compared.kind} ${change.patch.text}` : change.kind;
};

describe("the change of a file", () => {
  const both = review({ "working..working": ["web/a.ts"], "aaa111..working": ["web/a.ts", "src/new.ts"], "bbb..bbb": ["web/a.ts"] });

  it("is what is not committed yet, else that of the branch", async () => {
    assert.equal(await shown(both, "a.ts"), "uncommitted working..working >web/a.ts");
    assert.equal(await shown(both, "/app/src/new.ts"), "branch aaa111..working src/old.ts>src/new.ts");
    assert.equal(await shown(both, "b.ts"), "unchanged");
  });

  it("finds a file by its path from the root, by its old name, and in a large new folder", async () => {
    assert.equal(await shown(both, "web/a.ts"), "uncommitted working..working >web/a.ts");
    assert.equal(await shown(both, "src/old.ts"), "branch aaa111..working src/old.ts>src/new.ts");
    assert.equal(await shown(review({}, { folders: { gen: ["gen/a.ts"] } }), "gen/a.ts"), "uncommitted working..working >gen/a.ts");
  });

  it("is that of a new file, not of a renamed one that had its name", async () => {
    const files = [file("src/new.ts", "src/old.ts"), file("src/old.ts")];
    const renamed = { ...both, files: async () => ({ files, folders: [], cut: false }) };
    assert.equal(await shown(renamed, "src/old.ts"), "uncommitted working..working >src/old.ts");
  });

  it("is unknown when git's plugin did not list all files", async () => {
    const cut = { ...both, files: async () => ({ files: [], folders: [], cut: true }) };
    assert.equal(await shown(cut, "a.ts"), "cut");
  });

  it("is that of a commit, by the start of its id", async () => {
    assert.equal(await shown(both, "a.ts", "bbb"), "commit bbb..bbb >web/a.ts");
    // Older than the base branch, so the stack does not name it.
    assert.equal(await shown(review({ "0ld..0ld": ["web/a.ts"] }), "a.ts", "0ld"), "commit 0ld..0ld >web/a.ts");
  });

  it("is never the whole history", async () => {
    assert.equal(await shown(review({ "aaa111..working": ["web/a.ts"] }, { base: false }), "a.ts"), "unchanged");
    assert.equal(await shown(review({}, { revisions: [] }), "a.ts"), "unchanged");
  });
});

describe("a file that is edited", () => {
  it("is known as it was, with its own last line and line endings", () => {
    const patch = (before: string, after: string) => createTwoFilesPatch("a", "a", before, after, "", "", { context: 1000 });
    for (const [before, after] of [
      ["a\nb\n", "a\nc\n"],
      ["a\nb", "a\nb\n"],
      ["a\nb\n", "a\nb"],
      ["a\nb", "c\nb"],
      ["a\r\nb\r\n", "a\r\nc\r\n"],
      ["", "a\n"],
    ] as const)
      assert.equal(oldTextOf(patch(before, after)), before);
  });

  it("has one kind of line ending", () => {
    for (const fine of ["", "a", "a\nb\n", "a\r\nb\r\n", "a\r\n\r\n", "\n\n"]) assert.equal(hasMixedLineEndings(fine), false, JSON.stringify(fine));
    for (const mixed of ["a\r\nb\n", "\na\r\n", "a\rb\n", "a\r\n\n"]) assert.equal(hasMixedLineEndings(mixed), true, JSON.stringify(mixed));
  });
});

describe("what the model is asked", () => {
  const paths = ["a.ts", "b.ts", "c.ts"];

  it("reads an order, also with words around it, and adds what it forgot", () => {
    assert.deepEqual(orderFrom('Here: {"order": [2, 0, 2, 9, "x"], "mute": [0]}.', paths), { paths: ["c.ts", "a.ts", "b.ts"], muted: ["a.ts"] });
    for (const useless of ["", "null", "{}", '{"order": "all"}', '{"order": []}', "{ order"]) assert.equal(orderFrom(useless, paths), undefined);
  });

  it("stays short, however large the change is", () => {
    const patch = `--- a\n+++ b\n@@ -1 +1 @@\n${"+x\n".repeat(5000)}`;
    const files = Array.from({ length: 200 }, (_, index) => ({ path: `src/${index}.ts`, status: "modified" as const, additions: 1, deletions: 0, patch }));
    assert.ok(orderPrompt(files).length < 80_000);
    assert.match(orderPrompt(files), /### 199 src\/199\.ts/);
    const file = `${"// filler\n".repeat(20_000)}const wanted = true;\n${"// filler\n".repeat(20_000)}`;
    const prompt = explainPrompt({ path: "a.ts", lines: "+const wanted = true;", file, question: undefined });
    assert.ok(prompt.length < 45_000);
    assert.equal(prompt.split("const wanted").length, 3);
  });
});

describe("a language server", () => {
  it("is known by the name of the file", () => {
    assert.equal(languageOf("src/a.tsx")?.id, "typescriptreact");
    assert.equal(languageOf("README"), undefined);
    assert.equal(languageOf("a.constructor"), undefined);
  });

  it("answers in one of several shapes", () => {
    assert.equal(hoverText({ contents: [{ language: "ts", value: "let a" }, "Words"] }), "```ts\nlet a\n```\n\nWords");
    assert.equal(hoverText(null), "");
    const start = { start: { line: 4 } };
    assert.deepEqual(
      placesIn([
        { uri: "file:///a", range: start },
        { uri: "file:///a", range: start },
        { targetUri: "file:///b", targetSelectionRange: start },
      ]),
      [
        { uri: "file:///a", line: 5 },
        { uri: "file:///b", line: 5 },
      ],
    );
    assert.deepEqual(placesIn(null), []);
  });
});

describe("side by side", () => {
  const pairs = (before: string, after: string) => sideBySide(rowsOfPatch(createTwoFilesPatch("a", "a", before, after)).rows);

  it("puts a removed line beside the one that took its place", () => {
    assert.deepEqual(pairs("a\nb\nc\nd\n", "a\nB\nd\ne\n"), [{ left: 0, right: 0 }, { left: 1, right: 3 }, { left: 2 }, { left: 4, right: 4 }, { right: 5 }]);
  });

  it("indents what goes on on the next line as far as its text", () => {
    assert.deepEqual(["a", "  a", "\t\ta", ""].map(indentOf), [0, 2, 4, 0]);
  });

  it("tells patches apart", () => {
    assert.equal(fingerprintOf("+a"), fingerprintOf("+a"));
    assert.equal(new Set(["", "+a", "+b", "a+"].map(fingerprintOf)).size, 4);
  });
});

describe("a comment", () => {
  const { rows } = rowsOfPatch(createTwoFilesPatch("a", "a", "one\ntwo\nthree\n", "one\nTWO\nthree\n"));

  it("is on the lines as they are now, or on removed ones alone", () => {
    assert.deepEqual(placeOf(rows), { side: "new", line: 1, endLine: 3, quote: ["one", "TWO", "three"] });
    assert.deepEqual(placeOf(rows.slice(1, 2)), { side: "old", line: 2, endLine: 2, quote: ["two"] });
    assert.equal(placeOf([]), undefined);
  });

  it("follows its lines when they move, and is nowhere when they are gone", () => {
    const place = placeOf(rows.slice(2, 4));
    assert.ok(place);
    assert.equal(rowOfPlace(rows, place), 3);
    assert.equal(rowOfPlace(rowsOfFile("new\nnew\none\nTWO\nthree\n").rows, place), 4);
    assert.equal(rowOfPlace(rowsOfFile("one\ntwo\nthree!\n").rows, place), undefined);
  });

  it("is found again however many lines it is on", () => {
    const long = rowsOfFile(Array.from({ length: 80 }, (_, n) => `line ${n}`).join("\n")).rows;
    const place = placeOf(long);
    assert.equal(place?.quote.length, 50);
    assert.equal(place && rowOfPlace(long, place), 79);
  });

  it("stands with its replies", () => {
    const comments = [
      { comment: "a", parent: "" },
      { comment: "b", parent: "a" },
      { comment: "c", parent: "" },
    ];
    assert.deepEqual(
      threadsOf(comments).map(({ start, replies }) => [start.comment, replies.length]),
      [
        ["a", 1],
        ["c", 0],
      ],
    );
  });
});

describe("all files", () => {
  it("are folders in folders", () => {
    const name = (node: ReturnType<typeof treeOf>[number]): unknown => (node.children ? [node.id, node.children.map(name)] : node.id);
    assert.deepEqual(treeOf(["b.ts", "a10.ts", "a9.ts", "src/x/y.ts", "src/a.ts"]).map(name), [
      ["src", [["src/x", ["src/x/y.ts"]], "src/a.ts"]],
      "a9.ts",
      "a10.ts",
      "b.ts",
    ]);
  });

  it("are those on disk, whatever they are named", () => {
    assert.deepEqual(pathsFromGit("H a.ts\0H gone.ts\0R gone.ts\0? new file\n.ts\0"), ["a.ts", "new file\n.ts"]);
  });
});
