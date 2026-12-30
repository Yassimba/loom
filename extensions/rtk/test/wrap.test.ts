import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { after, test } from "node:test";
import { wrap } from "../src/wrap.ts";

const bin = mkdtempSync(join(tmpdir(), "rtk-"));
after(() => rmSync(bin, { recursive: true, force: true }));
const run = (command: string, PATH = process.env.PATH) => {
  const { status, stdout } = spawnSync("bash", ["-c", command], { encoding: "utf8", input: "typed\n", env: { ...process.env, PATH } });
  return { status, stdout };
};
/** Has a stand-in for `rtk rewrite` print `form` and exit with `code`. */
const withRtk = (form: string, code: number) => {
  writeFileSync(join(bin, "rtk"), `#!/bin/sh\ncat >/dev/null\nprintf '%s' '${form}'\nexit ${code}\n`);
  chmodSync(join(bin, "rtk"), 0o755);
  return `${bin}${delimiter}${process.env.PATH}`;
};

const COMMANDS = [
  "cat <<'X'\nit's $HOME \"q\"\nX",
  "x=1; echo $x `echo hi`",
  "printf '%s\\n' 'a  b' | wc -l",
  "echo one\nexit 7",
  "false",
  "cat",
  "echo hi # why",
];

test("runs a command as it is without rtk, or when rtk has no shorter form", () => {
  const without = "/usr/bin:/bin";
  for (const command of COMMANDS) assert.deepEqual(run(wrap(command), without), run(command, without), command);
  for (const code of [1, 2, 101]) {
    const path = withRtk("echo wrong", code);
    for (const command of COMMANDS) assert.deepEqual(run(wrap(command), path), run(command), command);
  }
});

test("runs rtk's shorter form, with its exit code", () => {
  for (const code of [0, 3]) assert.deepEqual(run(wrap("git status"), withRtk("echo short; exit 5", code)), { status: 5, stdout: "short\n" });
});
