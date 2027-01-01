import assert from "node:assert/strict";
import { it } from "node:test";
import type { PersonId } from "@earendil-works/pi-roam/v1";
import type { EntryRecord } from "@earendil-works/pi-roam/v1/worker";
import { gitCommands } from "../git-commands.ts";
import { MarkReader } from "../marks.ts";
import { shownTo } from "../use-marks.ts";

const YASSIN = "yassin" as PersonId;
const NOON = new Date(2027, 0, 5, 12).getTime();
const HOUR = 3_600_000;

let id = 0;
const entry = (kind: string, model: object, more: object = {}) => ({ id: ++id, kind, model: [model], ...more }) as unknown as EntryRecord;
const said = (text: string, timestamp: number) =>
  entry(
    "pi.harness.input",
    { role: "user", timestamp, content: ["sender", text].map((it) => ({ type: "text", text: it })) },
    { data: { author: { kind: "person", person: YASSIN, name: "Yassin" } } },
  );
const answered = (timestamp: number, content: object[], more: object = {}) => entry("pi.assistant", { role: "assistant", timestamp, content, ...more });
const ran = (timestamp: number, command: string) => [
  answered(timestamp, [{ type: "toolCall", id: `call ${id}`, name: "bash", arguments: { command } }]),
  entry("pi.tool-result", { role: "toolResult", toolCallId: `call ${id - 1}`, toolName: "bash", timestamp, content: [] }),
];
const looked = (timestamp: number) =>
  entry("pi.tool-result", { role: "toolResult", toolCallId: "look", toolName: "read", timestamp, content: [{ type: "image" }] });

function read(...entries: EntryRecord[]) {
  const reader = new MarkReader();
  for (const each of entries) reader.take(each);
  return reader.marks();
}
const kinds = (...entries: EntryRecord[]) => shownTo(read(...entries).marks, YASSIN).map(({ kind, text, count = 1 }) => [kind, text, count]);

it("marks work under the message that asked for it", () => {
  const text = (value: string) => ({ type: "text", text: value });
  const url = "https://github.com/yassimba/loom/pull/12";
  assert.deepEqual(
    kinds(
      said("Ship it", NOON),
      ...ran(NOON, `git commit -m "feat: add a map" && git push`),
      looked(NOON),
      looked(NOON),
      answered(NOON, [text(`Not \`${url}1\`, but ${url}.`)]),
      answered(NOON, [text(`Again ${url}`)], { stopReason: "aborted" }),
      answered(NOON, [], { stopReason: "error", errorMessage: "Overloaded\nmore" }),
      entry("pi.compaction", { role: "user", content: [], timestamp: NOON }),
      entry("yassimba.genui.card", {}),
    ),
    [
      ["you", "Ship it", 1],
      ["commit", "feat: add a map", 1],
      ["push", "", 1],
      ["picture", "", 2],
      ["pull", "12", 1],
      ["stopped", "", 1],
      ["failed", "Overloaded", 1],
      ["summary", "", 1],
      ["card", "", 1],
    ],
  );
});

it("marks a new day and a long pause, before the message that ends it", () => {
  const all = kinds(said("One", NOON), said("Two", NOON + HOUR / 2), said("Three", NOON + 3 * HOUR), said("Four", NOON + 12.5 * HOUR));
  assert.deepEqual(
    all.map(([kind]) => kind),
    ["you", "you", "day", "you", "day", "you"],
  );
});

it("marks a commit once if a check refused it at first", () => {
  const commit = `git commit -q -m "fix: a bug"`;
  assert.deepEqual(kinds(...ran(NOON, commit), answered(NOON, [{ type: "text", text: "The check failed." }]), ...ran(NOON, commit)), [
    ["commit", "fix: a bug", 1],
  ]);
});

it("goes on where it stopped", () => {
  const entries = [said("One", NOON), ...ran(NOON, `git commit -m "a: b"`), said("Two", NOON)];
  const reader = new MarkReader();
  for (const each of [...entries.slice(0, 2), ...entries]) reader.take(each);
  assert.deepEqual(reader.marks(), read(...entries));
});

it("finds the commits in a command, and only those", () => {
  const of = (command: string) => gitCommands(command).map(({ kind, subject }) => (subject ? `${kind} ${subject}` : kind));
  assert.deepEqual(of("cd a; git add -A && git commit -qF - <<'E'\nfeat: say it\n\nMore\nE\ngit push -u origin HEAD"), ["commit feat: say it", "push"]);
  assert.deepEqual(of("cat > /tmp/m <<'E'\nfix: that\nE\ngit -C ../b commit -q -F /tmp/m"), ["commit fix: that"]);
  assert.deepEqual(of(`git commit -m "$(cat <<'E'\ndocs: this\nE\n)"`), ["commit docs: this"]);
  assert.deepEqual(of(`git commit -m "fix: say \\"no\\""`), [`commit fix: say "no"`]);
  assert.deepEqual(of("git commit -qm x; git -c user.name=a commit -m 'a b'; git commit --amend --no-edit"), []);
  assert.deepEqual(of("cat > run.sh <<'E'\ngit commit -m 'never'\nE\ngrep 'git push' log; git log --grep commit"), []);
});
