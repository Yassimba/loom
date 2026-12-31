import assert from "node:assert/strict";
import { test } from "node:test";
import { BACKGROUND_CONTEXT, checkValue } from "@earendil-works/pi-roam/v1";
import { INPUT_ENTRY } from "@earendil-works/pi-roam/v1/harness";
import type { EntryRecord } from "@earendil-works/pi-roam/v1/worker";
import { askerIn } from "../../../hosts/asker.ts";
import { type SharedPi, SharedSession } from "../contract.ts";
import { quoted, READ_BUDGET, readSession, sessionsOf } from "../remote.ts";
import { folderEnd, hitsIn, matching, piIn, placesNow, undisputed } from "../shared-session.ts";
import { renamed } from "../tunnel.ts";
import { sharedSessionMention } from "../worker.ts";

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
  const page = quoted([said(7, "c"), said(5, "b"), said(3, "a")], true, 30);
  assert.deepEqual(
    page.entries.map(({ entry }) => entry),
    [3, 5, 7],
  );
  assert.equal(page.before, 3);
  assert.equal(quoted([said(3, "a")], false, 30).before, undefined);
});

test("a read past the budget goes on where it stopped", () => {
  const long = "x".repeat(READ_BUDGET - 1);
  const page = quoted([said(7, long), said(5, "bb"), said(3, "a")], false, 30);
  assert.deepEqual([page.entries.length, page.before, page.truncated], [1, 7, true]);
  const one = quoted([said(7, "x".repeat(READ_BUDGET + 1))], false, 30);
  assert.deepEqual([one.entries[0]?.text.length, one.truncated], [READ_BUDGET, true]);
});

test("a read counts only messages with text", () => {
  const call = (id: number) => ({ id, model: [{ role: "assistant", content: [{ type: "toolCall", name: "bash" }] }] }) as never;
  const result = (id: number) => ({ id, model: [{ role: "toolResult", content: [] }] }) as never;
  const page = quoted([said(9, "c"), result(8), call(7), said(5, "b"), said(3, "a")], false, 2);
  assert.deepEqual([page.entries.map(({ entry }) => entry), page.before, page.truncated], [[5, 7, 9], 5, false]);
});

test("a read goes on past tool calls until it has its messages, but not for ever", async () => {
  const read = async (last: number, every: number) => {
    let pages = 0;
    const entries = async ({ maxEntry = last, limit }: { maxEntry?: number; limit: number }) => {
      pages++;
      const ids = Array.from({ length: Math.min(limit, maxEntry) }, (_, i) => maxEntry - i).reverse();
      return { items: ids.map((id) => (id % every ? { id, model: [{ role: "toolResult", content: [] }] } : said(id, "hi"))), more: maxEntry > limit };
    };
    const host = { get: async () => ({ entries, release() {} }) } as never;
    const answer = await readSession(host, { session: "s", conversation: "c", limit: 5 } as never, new Map(), BACKGROUND_CONTEXT);
    return { found: answer.entries.map(({ entry }) => entry), before: answer.before, pages };
  };
  assert.deepEqual(await read(1000, 40), { found: [840, 880, 920, 960, 1000], before: 840, pages: 2 });
  assert.deepEqual(await read(1000, 1001), { found: [], before: 701, pages: 3 });
  assert.deepEqual(await read(50, 40), { found: [40], before: undefined, pages: 1 });
});

test("a session stays open for a minute after a read, so the next one need not open it again", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let held = 0;
  let opened = 0;
  const get = async () => {
    if (held++ === 0) opened++;
    return { entries: async () => ({ items: [said(1, "hi")], more: false }), release: () => held-- };
  };
  const read = () => readSession({ get } as never, { session: "s", conversation: "c" } as never, new Map(), BACKGROUND_CONTEXT);
  await read();
  t.mock.timers.tick(59_000);
  await read();
  assert.equal(opened, 1);
  t.mock.timers.tick(59_000);
  assert.equal(held, 1, "a read starts the minute again");
  t.mock.timers.tick(1_000);
  assert.equal(held, 0);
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

const at = { pi: "pi-1", session: "s-1" };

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

    owner: "Orson",
    status: "online",
    sessions: [row("1", "Functions", "verifier", 1), row("2", "UI", "verifier", 5), row("3", "", null, 9)],
  },
  { pi: "r", owner: "Rob", status: "offline", sessions: [row("4", "Mill functions", "mill", 3)] },
] as unknown as SharedPi[];
const names = (query: string) => matching(pis, query).map(({ name }) => name);

test("shared sessions match by name, project or person", () => {
  assert.deepEqual(names("").toSorted(), ["Functions", "Mill functions", "UI"]);
  assert.equal(names("")[0], "UI");
  assert.deepEqual(names("functions").toSorted(), ["Functions", "Mill functions"]);
  assert.deepEqual(names("orson"), ["UI", "Functions"]);
  assert.deepEqual(names("zzz"), []);
  assert.deepEqual(matching(pis, "ui")[0]?.hint, "Orson › verifier");
});

const idle = { attention: "none" } as const;
const working = { attention: "working" } as const;
test("a closed folder says that a session in it is working, an open one leaves that to the session", () => {
  assert.equal(folderEnd("online", [idle, working], false), "working");
  assert.equal(folderEnd("online", [idle, working], true), undefined);
  assert.equal(folderEnd("online", [idle], false), undefined);
});

test("a folder says that its Pi can't be reached or shares nothing, open or closed", () => {
  for (const open of [true, false]) {
    for (const status of ["connecting", "offline", "failed"] as const) assert.equal(folderEnd(status, [working], open), status);
    assert.equal(folderEnd("online", [], open), "nothing");
  }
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

const places = { "their-project": "o", "their-session": "o", "robs-session": "r" };
test("a question goes to the Pi whose place it names, and stays here for anything else", () => {
  assert.equal(piIn({ workspace: "their-session", thing: "" }, places), "o");
  assert.equal(piIn({ session: "robs-session", conversation: "1" }, places), "r");
  for (const own of [{ workspace: "mine", under: "their-session" }, { workspace: "" }, { query: "their-session" }, {}, null])
    assert.equal(piIn(own, places), undefined);
});

test("a session that is no place, or that two Pis claim, is on none of them: not in the list or a search, nor for a page or a tag", () => {
  const place = (last: string) => `01a2bdae-7da6-7156-bb37-07d6e4b26d3${last}`;
  const state = (pi: string, claims: string[]) => ({ pi, owner: pi, status: "online", claims, sessions: claims.map((session) => ({ session })) }) as never;
  const seen = (...states: never[]) => {
    const { pis, places } = undisputed(states);
    const listed = pis.map(({ sessions }) => sessions.map(({ session }) => session));
    const everything = states.flatMap(({ claims }: { claims: string[] }) => claims.map((session) => ({ session })));
    assert.deepEqual(
      pis.map(({ sessions }) => hitsIn(sessions, everything).map(({ session }) => session)),
      listed,
    );
    return [places, listed];
  };
  assert.deepEqual(seen(state("o", [place("1"), "", "1", "constructor"]), state("r", [place("2")])), [
    { [place("1")]: "o", [place("2")]: "r" },
    [[place("1")], [place("2")]],
  ]);
  assert.deepEqual(seen(state("o", [place("1")]), state("r", [place("1"), place("2")])), [{ [place("2")]: "r" }, [[], [place("2")]]]);
});

test("a Pi keeps its places while it is away, and loses those it stops sharing", () => {
  const pis = (o: string, r: string) =>
    [
      { pi: "o", status: o },
      { pi: "r", status: r },
    ] as never;
  assert.deepEqual(placesNow(places, {}, []), places);
  assert.deepEqual(placesNow(places, {}, pis("connecting", "offline")), places);
  assert.deepEqual(placesNow(places, { "their-project": "o" }, pis("online", "failed")), { "their-project": "o", "robs-session": "r" });
  assert.deepEqual(placesNow(places, {}, [{ pi: "r", status: "offline" }]), { "robs-session": "r" });
});

test("ids change both ways and leave a message as long as it was", () => {
  const said = Buffer.from("in aaaa by bbbb, aaaa");
  const there = renamed(said, [
    ["aaaa", "xxxx"],
    ["bbbb", "yyyy"],
  ]);
  assert.equal(Buffer.from(there).toString(), "in xxxx by yyyy, xxxx");
  assert.equal(Buffer.from(renamed(said, [["aaaa", "longer"]])).toString(), said.toString());
  assert.equal(said.toString(), "in aaaa by bbbb, aaaa");
});
