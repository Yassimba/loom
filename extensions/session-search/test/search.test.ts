import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, test } from "node:test";
import { openChats, searchChats } from "../src/search.ts";

let folder: string;
let path: string;
let saved: DatabaseSync;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "session-search-"));
  path = join(folder, "search.sqlite");
  saved = new DatabaseSync(path);
  // As Pi Roam makes it; access.test.ts searches one that Pi Roam made itself.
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

const say = (session: string, entry: number, role: "user" | "assistant", text: string) =>
  saved
    .prepare("INSERT INTO messages (session, conversation, entry, role, messageAt, text) VALUES (?, 'main', ?, ?, ?, ?)")
    .run(session, entry, role, entry, text);
function search(queries: string[], sessions = ["a", "b"]) {
  const limit = 5;
  const chats = openChats(path);
  try {
    return searchChats(chats, { queries, sessions, limit });
  } finally {
    chats.close();
  }
}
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
  assert.ok(text.length <= 1502);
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

test("a message found by meaning too comes first, and only from the given sessions", () => {
  say("a", 1, "user", "aluminium cable");
  say("b", 1, "user", "The wires are made of a light metal. It bends easily");
  const alike = [
    { session: "b", entry: 1, start: 0 },
    { session: "a", entry: 1, start: 0 },
    { session: "gone", entry: 9, start: 0 },
  ];
  const chats = openChats(path);
  const found = (sessions: string[]) => searchChats(chats, { queries: ["aluminium"], sessions, limit: 5 }, alike).map(({ session }) => session);
  assert.deepEqual(found(["a", "b"]), ["a", "b"]);
  assert.deepEqual(found(["a"]), ["a"]);
  chats.close();
});

test("a query can hold any characters", () => {
  say("a", 1, "user", 'Run "npm test" (again)');
  for (const query of ['"', "npm* AND (", "a:b", "'; --", "\0", "NOT", ""]) search([query]);
  assert.equal(search(['"npm'])[0]?.session, "a");
});

test("chats saved in an unknown format are refused", () => {
  saved.exec("PRAGMA user_version = 3");
  assert.throws(() => openChats(path), /format \(3\)/);
});
