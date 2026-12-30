import { execFile, execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Request, Run } from "../src/tokei.ts";
import { countLines } from "../src/tool.ts";

const installed = () => {
  try {
    return Boolean(execFileSync("tokei", ["--version"]));
  } catch {
    return false;
  }
};
export const skip = !installed() && "tokei is not installed";

const RETRY = { recursive: true, force: true, maxRetries: 5, retryDelay: 100 };

/** A real git repository, in a folder with a space in its name, and the real tokei to count it. */
export function repository() {
  // `native` gives Windows its long names, as git does.
  const top = realpathSync.native(mkdtempSync(join(tmpdir(), "count-")));
  const repo = join(top, "my repo");
  const temp = join(top, "temp");
  for (const folder of [repo, temp]) mkdirSync(folder);
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: repo, encoding: "utf8" });
  const runIn =
    (cwd: string): Run =>
    ([program = "", ...args]) =>
      new Promise((done) => execFile(program, args, { cwd }, (error, stdout, stderr) => done({ code: error ? 1 : 0, stdout, stderr })));
  git("init", "-q", "-b", "main");
  return {
    top,
    repo,
    temp,
    git,
    write(path: string, text: string) {
      mkdirSync(dirname(join(repo, path)), { recursive: true });
      writeFileSync(join(repo, path), text);
    },
    count: (request: Request, cwd = repo) =>
      countLines(request, { run: runIn(cwd), tempDir: () => mkdtemp(join(temp, "t-")), remove: (folder) => rm(folder, RETRY) }),
    remove: () => rmSync(top, RETRY),
  };
}
