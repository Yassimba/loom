import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import addDir from "../extensions/pi-add-dir/pi.ts";

test("add-dir follows the CLI branch and never removes files", async (t) => {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), "loom-dirs-")));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const dir = join(cwd, "other project");
  mkdirSync(dir);
  writeFileSync(join(dir, "AGENTS.md"), "private instructions");
  const commands = {},
    events = {},
    branch = [],
    messages = [];
  const ctx = { cwd, sessionManager: { getBranch: () => branch }, ui: { setStatus() {}, notify: (m) => messages.push(m) } };
  addDir({
    registerCommand: (k, v) => (commands[k] = v),
    on: (k, v) => (events[k] = v),
    appendEntry: (customType, data) => branch.push({ type: "custom", customType, data }),
  });
  const prompt = () => {
    const sections = {};
    events.before_agent_start({ systemPromptOptions: { sections } }, ctx);
    return Object.values(sections).join("");
  };
  events.session_start({}, ctx);
  assert.ok(commands["add-dir"].getArgumentCompletions("oth")[0].value.startsWith("other project"));
  for (const path of ["missing", "other project/AGENTS.md", '"other project"', dir]) await commands["add-dir"].handler(path, ctx);
  assert.equal(branch.length, 1);
  assert.match(prompt(), /AGENTS.md/);
  assert.doesNotMatch(prompt(), /private instructions/);
  await commands.dirs.handler("", ctx);
  assert.equal(messages.at(-1), dir);
  await commands["rm-dir"].handler("other project", ctx);
  assert.equal(prompt(), "");
  branch.pop();
  events.session_start({}, ctx);
  assert.ok(prompt().includes(dir));
  assert.equal(realpathSync(dir), dir);
});
