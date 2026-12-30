import assert from "node:assert/strict";
import { test } from "node:test";
import type { Machine, Request, Run } from "../src/tokei.ts";
import { countLines as countOn } from "../src/tool.ts";

const none = async (): Promise<never> => assert.fail("counting needs no temporary folder");
const countLines = (request: Request, run: Run) => countOn(request, { run, tempDir: none, remove: none } satisfies Machine);

const report = (name: string, code: number, blobs = {}) => ({ name, stats: { code, comments: 2, blanks: 1, blobs } });
const tokei =
  (languages: Record<string, unknown[]>, asked: string[][] = []): Run =>
  async (command) => {
    if (command[0] === "git") return { code: 128, stdout: "", stderr: "fatal: not a git repository" };
    asked.push(command);
    const all = Object.entries({ ...languages, Total: [] }).map(([name, reports]) => [name, { reports }]);
    return { code: 0, stdout: JSON.stringify(Object.fromEntries(all)), stderr: "" };
  };

test("adds up files, languages and the code embedded in a file", async () => {
  const run = tokei({ Markdown: [report("a.md", 0, { BASH: { code: 4, comments: 0, blanks: 0 } })], Rust: [report("b.rs", 10), report("c.rs", 20)] });
  assert.deepEqual(await countLines({ detailed: true }, run), {
    paths: ["."],
    total: { files: 3, lines: 43, code: 34, comments: 6, blanks: 3 },
    languages: [
      { language: "Rust", files: 2, lines: 36, code: 30, comments: 4, blanks: 2 },
      { language: "Markdown", files: 1, lines: 7, code: 4, comments: 2, blanks: 1 },
    ],
    folders: [{ folder: "./ (files directly in it)", files: 3, lines: 43, code: 34, comments: 6, blanks: 3 }],
    largest: [
      { file: "c.rs", lines: 23, code: 20, comments: 2, blanks: 1 },
      { file: "b.rs", lines: 13, code: 10, comments: 2, blanks: 1 },
      { file: "a.md", lines: 7, code: 4, comments: 2, blanks: 1 },
    ],
  });
});

test("passes paths and patterns on as they are, never as options", async () => {
  const asked: string[][] = [];
  await countLines({ paths: ["--files", "my folder"], exclude: ["*.md"] }, tokei({}, asked));
  assert.deepEqual(asked, [["tokei", "--output=json", "--hidden", "--exclude=.git", "--exclude=*.md", "--", "--files", "my folder"]]);
});

test("names the paths it could not count, with the paths of Windows too", async () => {
  const run = tokei({ Rust: [report("src\\b.rs", 1), report("C:\\work\\lib/c.rs", 1), report("./docs/d.rs", 1)] });
  const { uncounted } = await countLines({ paths: ["src", "src\\", "src/b.rs", "C:\\work", "./docs/", ".", "LICENSE", "sr"] }, run);
  assert.deepEqual(uncounted, {
    files: 2,
    kinds: [
      { kind: "LICENSE", files: 1 },
      { kind: "sr", files: 1 },
    ],
  });
});

test("says how to install tokei, or what tokei said", async () => {
  const missing = /^Error: tokei_missing: .*winget install XAMPPRocky\.tokei/;
  await assert.rejects(
    countLines({}, async () => Promise.reject(new Error("spawn tokei ENOENT"))),
    missing,
  );
  await assert.rejects(
    countLines({}, async () => ({ code: 1, stdout: "", stderr: "spawn tokei ENOENT" })),
    missing,
  );
  await assert.rejects(
    countLines({ paths: ["nope"] }, async () => ({ code: 1, stdout: "", stderr: "Error: 'nope' not found.\n" })),
    /^Error: path_not_found: There is no file or folder "nope"\. List its folder/,
  );
});
