import assert from "node:assert/strict";
import { test } from "node:test";
import { checkValue } from "@earendil-works/pi-roam/v1";
import { INPUT_ENTRY } from "@earendil-works/pi-roam/v1/harness";
import type { EntryRecord } from "@earendil-works/pi-roam/v1/worker";
import { type ReadAnswer, type SharedPi, SharedSession } from "../contract.ts";
import { quoted, READ_BUDGET, sessionsOf } from "../remote.ts";
import { linkTo, matching, withNewest, withOlder } from "../shared-session.ts";
import { askerIn, sharedSessionMention } from "../worker.ts";

const input = (author: object) => ({ id: 1, kind: INPUT_ENTRY, data: { author } }) as unknown as EntryRecord;
const said = (id: number, text: string) =>
  ({ id, kind: "pi.assistant", model: [{ role: "assistant", content: [{ type: "text", text }] }] }) as unknown as EntryRecord;
const yassin = input({ kind: "person", person: "yassin", name: "Yassin" });
const rob = input({ kind: "person", person: "rob", name: "Rob" });
const subagent = input({ kind: "subagent", conversation: "c", name: "s", outcome: "answered" });
const otherSession = input({ kind: "agent", session: "s", name: "Rob's session" });

test("the newest message says whose work it is", () => {
  assert.equal(askerIn([said(9, "hi"), yassin, rob]), "yassin");
  assert.equal(askerIn([said(9, "hi"), rob, yassin]), "rob");
});

test("an agent never counts as a person, as others can tell it what to say", () => {
  assert.equal(askerIn([subagent, yassin]), null);
  assert.equal(askerIn([input({ kind: "conversation", conversation: "2", name: "helper" }), yassin]), null);
  assert.equal(askerIn([otherSession, yassin]), null);
  assert.equal(askerIn([said(9, "hi")]), undefined);
});

test("a read is oldest first and says where the entries above it start", () => {
  const page = quoted([said(7, "c"), said(5, "b"), said(3, "a")], true);
  assert.deepEqual(
    page.entries.map(({ entry }) => entry),
    [3, 5, 7],
  );
  assert.equal(page.before, 3);
  assert.equal(quoted([said(3, "a")], false).before, undefined);
});

test("a read past the budget goes on where it stopped", () => {
  const long = "x".repeat(READ_BUDGET - 1);
  const page = quoted([said(7, long), said(5, "bb"), said(3, "a")], false);
  assert.deepEqual([page.entries.length, page.before, page.truncated], [1, 7, true]);
  const one = quoted([said(7, "x".repeat(READ_BUDGET + 1))], false);
  assert.deepEqual([one.entries[0]?.text.length, one.truncated], [READ_BUDGET, true]);
});

test("sessions name their project, the newest first", () => {
  const row = (workspace: string, names: string[], touchedAt: number) =>
    ({
      workspace,
      name: names.at(-1) ?? "",
      path: names.map((name) => ({ workspace: `id-${name}`, name })),
      activity: { touchedAt, attention: "none" },
    }) as never;
  const [first, second] = sessionsOf([row("a", ["Root", "hello\n there"], 1), row("b", ["Root", "verifier", "UI"], 2)]);
  assert.deepEqual([first?.session, first?.project], ["b", { id: "id-verifier", name: "verifier" }]);
  assert.deepEqual([second?.name, second?.project], ["hello there", null]);
});

const at = { pi: "pi-1", organization: "org_1", session: "s-1" };

test("a session opens in the Mac app or in Radius", () => {
  assert.equal(linkTo(at, true), "com.earendil.pi-roam://open/pi-1/at/w/s-1?app=pi.coding.app");
  assert.equal(linkTo(at, false), "https://radius.earendil.com/pi/org_1/pi-1/at/w/s-1?app=pi.coding.app");
});

test("a mention can't name a page outside a session's", () => {
  assert.equal(checkValue(SharedSession, at), undefined);
  for (const session of ["../x", "a b", "s?x=1", ""]) assert.notEqual(checkValue(SharedSession, { ...at, session }), undefined);
});

const row = (session: string, name: string, project: string | null, touchedAt: number) => ({
  session,
  name,
  project: project && { id: project, name: project },
  touchedAt,
  attention: "none",
});
const pis = [
  {
    pi: "o",
    organization: "org",
    owner: "Orson",
    status: "online",
    sessions: [row("1", "Functions", "verifier", 1), row("2", "UI", "verifier", 5), row("3", "", null, 9)],
  },
  { pi: "r", organization: "org", owner: "Rob", status: "offline", sessions: [row("4", "Turbine functions", "turbine", 3)] },
] as unknown as SharedPi[];
const names = (query: string) => matching(pis, query).map(({ name }) => name);

test("shared sessions match by name, project or person", () => {
  assert.deepEqual(names("").toSorted(), ["Functions", "Turbine functions", "UI"]);
  assert.equal(names("")[0], "UI");
  assert.deepEqual(names("functions").toSorted(), ["Functions", "Turbine functions"]);
  assert.deepEqual(names("orson"), ["UI", "Functions"]);
  assert.deepEqual(names("zzz"), []);
  assert.deepEqual(matching(pis, "ui")[0]?.hint, "Orson › verifier");
});

test("a mention gives the agent ids and no content", async () => {
  assert.deepEqual(sharedSessionMention.ids(at), [
    ["pi", "pi-1"],
    ["session", "s-1"],
  ]);
  const expanded = await sharedSessionMention.expand(at, {} as never, {} as never, {} as never);
  assert.equal(expanded.kind, "expanded");
  assert.match(JSON.stringify(expanded), /shared_pis__read/);
});

const answer = (ids: number[], before?: number) =>
  ({
    entries: ids.map((entry) => ({ entry, role: "assistant", text: `${entry}` })),
    ...(before === undefined ? {} : { before }),
    truncated: false,
  }) as unknown as ReadAnswer;
const idsOf = ({ entries, before }: ReadAnswer) => [entries.map(({ entry }) => Number(entry)), before];

test("a session read again keeps the older messages and adds the new ones", () => {
  assert.deepEqual(idsOf(withNewest(undefined, answer([5, 6], 5))), [[5, 6], 5]);
  const shown = withOlder(answer([5, 6], 5), answer([2, 3], 2));
  assert.deepEqual(idsOf(shown), [[2, 3, 5, 6], 2]);
  assert.deepEqual(idsOf(withNewest(shown, answer([6, 7], 6))), [[2, 3, 5, 6, 7], 2]);
});

test("a session read again never hides that messages are missing", () => {
  assert.deepEqual(idsOf(withNewest(answer([2, 3]), answer([8, 9], 8))), [[8, 9], 8]);
  assert.deepEqual(idsOf(withNewest(answer([2, 3]), answer([4]))), [[2, 3, 4], undefined]);
});
