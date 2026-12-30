import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, test } from "node:test";
import { openChats, readChat, searchChats } from "../own-chats.ts";

let folder: string;
let path: string;
let saved: DatabaseSync;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "own-chats-"));
  path = join(folder, "search.sqlite");
  saved = new DatabaseSync(path);
  // As Pi Roam makes it; own-search.test.ts searches one that Pi Roam made itself.
  saved.exec(`
    CREATE TABLE messages (rowid INTEGER PRIMARY KEY, session TEXT NOT NULL, conversation TEXT NOT NULL, entry INTEGER NOT NULL,
      role TEXT NOT NULL, messageAt INTEGER NOT NULL, text TEXT NOT NULL, UNIQUE (session, entry)) STRICT;
    CREATE VIRTUAL TABLE message_search USING fts5(text, content='messages', content_rowid='rowid');
    CREATE TRIGGER messages_insert AFTER INSERT ON messages BEGIN INSERT INTO message_search (rowid, text) VALUES (new.rowid, new.text); END;
    PRAGMA user_version = 2;`);
});
afterEach(() => {
  saved.close();
  rmSync(folder, { recursive: true });
});

const say = (session: string, entry: number, role: "user" | "assistant", text: string, conversation = "main") =>
  saved
    .prepare("INSERT INTO messages (session, conversation, entry, role, messageAt, text) VALUES (?, ?, ?, ?, ?, ?)")
    .run(session, conversation, entry, role, entry, text);
function within<T>(use: (chats: DatabaseSync) => T): T {
  const chats = openChats(path);
  try {
    return use(chats);
  } finally {
    chats.close();
  }
}
const searchAll = (queries: string[], sessions = ["a", "b"], limit = 5) => within((chats) => searchChats(chats, { queries, sessions, limit }));
const search = (queries: string[], sessions?: string[]) => searchAll(queries, sessions).matches;
const read = (session: string, entry: number) => within((chats) => readChat(chats, { session, entry }));
const sessionsOf = (queries: string[]) => search(queries).map(({ session }) => session);

test("one matching word is enough, and more of them rank higher", () => {
  say("a", 1, "user", "A cable was cut");
  say("b", 1, "user", "The cable model needs a review");
  assert.deepEqual(sessionsOf(["which cable model did we choose"]), ["b", "a"]);
});

test("a message that two wordings find comes before one that a single wording finds", () => {
  say("a", 1, "user", "invoice");
  say("b", 1, "user", "The payment for the invoice of last month is still open");
  assert.deepEqual(sessionsOf(["invoice", "payment"]), ["b", "a"]);
});

test("an answer comes with its question", () => {
  say("a", 1, "user", "What did we pick?");
  say("a", 2, "assistant", "We picked aluminium.");
  say("a", 3, "user", "Thanks");
  assert.deepEqual(search(["aluminium"]), [{ session: "a", entry: 2, role: "assistant", at: 2, question: "What did we pick?", text: "We picked aluminium." }]);
});

test("a long message is cut around the match", () => {
  say("a", 1, "assistant", `${"Nothing here. ".repeat(500)}We picked aluminium.${" Nothing here.".repeat(500)}`);
  const text = search(["aluminium"])[0]?.text ?? "";
  assert.match(text, /^….*We picked aluminium\..*…$/);
  assert.ok(text.length <= 802);
});

test("only the given sessions are searched", () => {
  say("a", 1, "user", "aluminium");
  assert.deepEqual(search(["aluminium"], ["b"]), []);
  assert.deepEqual(search(["aluminium"], []), []);
});

test("sessions left out take no place in the answer", () => {
  for (let entry = 1; entry <= 60; entry++) say("a", entry, "user", "aluminium");
  say("b", 1, "user", "The cable we picked is made of aluminium");
  assert.equal(search(["aluminium"], ["b"]).length, 1);
});

test("a word also finds its other forms", () => {
  say("a", 1, "user", "This skill was scanned");
  assert.equal(search(["skills"]).length, 1);
  say("b", 1, "user", "Publish the release");
  assert.equal(search(["publishing"])[0]?.session, "b");
});

test("a query can hold any characters", () => {
  say("a", 1, "user", 'Run "npm test" (again)');
  for (const query of ['"', "npm* AND (", "a:b", "'; --", "\0", "NOT", ""]) search([query]);
  assert.equal(search(['"npm'])[0]?.session, "a");
});

test("the same text said twice takes one place", () => {
  say("a", 1, "user", "aluminium");
  say("a", 2, "user", "aluminium");
  say("b", 1, "user", "The cable we picked is made of aluminium");
  say("c", 1, "user", "aluminium");
  const { matches, others } = searchAll(["aluminium"], ["a", "b", "c"]);
  assert.deepEqual(
    matches.map(({ session }) => session),
    ["a", "b"],
  );
  assert.deepEqual(others, []);
});

test("what a person asked comes before the prompt an agent wrote for a subagent", () => {
  say("a", 1, "user", "Review this");
  say("a", 2, "user", "aluminium cable", "helper");
  say("b", 1, "user", "Is the cable that we picked last month for the station made of aluminium?");
  assert.deepEqual(sessionsOf(["aluminium cable"]), ["b", "a"]);
});

test("what a subagent found ranks like any answer", () => {
  say("a", 1, "user", "Review this");
  say("a", 2, "assistant", "aluminium cable", "helper");
  say("b", 1, "user", "Is the cable that we picked last month for the station made of aluminium?");
  assert.deepEqual(sessionsOf(["aluminium cable"]), ["a", "b"]);
});

test("a session that the best matches crowd out is still named, once", () => {
  for (let entry = 1; entry <= 5; entry++) say("a", entry, "user", `aluminium ${entry}`);
  say("b", 7, "user", `The cable we picked last month is made of aluminium. ${"More about it. ".repeat(50)}`);
  say("c", 7, "user", `The cable we picked last month for the station is made of aluminium. ${"More about it. ".repeat(60)}`);
  say("b", 8, "user", `Yes, that long cable for the station is really made of aluminium. ${"More about it. ".repeat(90)}`);
  const { matches, others } = searchAll(["aluminium"], ["a", "b", "c"]);
  assert.ok(matches.every(({ session }) => session === "a"));
  assert.deepEqual(
    others.map(({ session, entry }) => [session, entry]),
    [
      ["b", 7],
      ["c", 7],
    ],
  );
  assert.match(others[0]?.about ?? "", /aluminium/);
  assert.ok((others[0]?.about.length ?? 0) <= 202);
});

test("a message is read whole, with the messages around it", () => {
  const long = `Start. ${"We looked at many cables. ".repeat(1000)}We picked aluminium.`;
  for (let entry = 1; entry <= 20; entry++) say("a", entry, "assistant", entry === 10 || entry === 11 ? long : `message ${entry}`);
  say("b", 9, "user", "another session");
  const entries = read("a", 10);
  assert.deepEqual(
    entries.map(({ entry }) => entry),
    [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
  );
  assert.equal(entries[5]?.text, long);
  assert.match(entries[6]?.text ?? "", /^Start\..*…$/);
  assert.equal(read("a", 11)[5]?.text, long);
});

test("reading stays in one conversation, and starts and ends with it", () => {
  say("a", 1, "user", "Review this");
  say("a", 2, "user", "Check the cable", "helper");
  say("a", 3, "assistant", "It is aluminium.", "helper");
  say("a", 4, "assistant", "Reviewed.");
  assert.deepEqual(
    read("a", 3).map(({ entry }) => entry),
    [2, 3],
  );
});

test("a message that isn't there reads as nothing", () => {
  assert.deepEqual(read("a", 1), []);
});

test("chats saved in an unknown format are refused", () => {
  saved.exec("PRAGMA user_version = 3");
  assert.throws(() => openChats(path), /format \(3\)/);
});
