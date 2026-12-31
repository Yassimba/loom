import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { findProgram, install } from "../src/program.ts";

await install(process.env);
const program = findProgram("");
assert.ok(program, "br is not where it was installed");
assert.match(execFileSync(program, ["--version"], { encoding: "utf8" }), /^br \d/);
