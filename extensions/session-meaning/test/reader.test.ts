import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, test } from "node:test";
import { download } from "../download.mjs";
import { ONNX } from "../model.mjs";
import { Reader } from "../reader.mjs";

let folder: string;
let chats: DatabaseSync;
let reader: Reader;
/** The texts the model had to work on. */
let worked: string[];
// Stands in for the real model, which is too large for a test. It knows two subjects.
const vector = async (text: string) => Float32Array.of(/cat|feline/i.test(text) ? 1 : 0, /money|invoice/i.test(text) ? 1 : 0, 0.01);
const model = {
  message: (text: string) => {
    worked.push(text);
    return vector(text);
  },
  question: vector,
};
const open = () => new Reader({ chats: join(folder, "search.sqlite"), format: 2, saved: join(folder, "vectors.sqlite"), model, size: 3 });

beforeEach(() => {
  worked = [];
  folder = mkdtempSync(join(tmpdir(), "session-meaning-"));
  chats = new DatabaseSync(join(folder, "search.sqlite"));
  chats.exec(`CREATE TABLE messages (rowid INTEGER PRIMARY KEY, session TEXT NOT NULL, conversation TEXT NOT NULL, entry INTEGER NOT NULL,
    role TEXT NOT NULL, messageAt INTEGER NOT NULL, text TEXT NOT NULL, UNIQUE (session, entry)) STRICT; PRAGMA user_version = 2`);
  reader = open();
});
afterEach(() => {
  reader.close();
  chats.close();
  rmSync(folder, { recursive: true });
});

const say = (session: string, entry: number, text: string) =>
  chats
    .prepare("INSERT INTO messages (session, conversation, entry, role, messageAt, text) VALUES (?, 'main', ?, 'user', ?, ?)")
    .run(session, entry, entry, text);
const find = (query: string, sessions = ["a", "b"]) => reader.search({ queries: [query], sessions, limit: 5 });

test("finds a message about the same in other words, and nothing about something else", async () => {
  say("a", 1, "The cat is asleep");
  say("b", 1, "Send the invoice");
  await reader.sync();
  assert.deepEqual(await find("feline"), [{ session: "a", entry: 1, start: 0 }]);
});

test("searches only the given sessions", async () => {
  say("a", 1, "The cat is asleep");
  await reader.sync();
  assert.deepEqual(await find("feline", ["b"]), []);
  assert.deepEqual(await find("feline", []), []);
});

test("tells where in a long message it is", async () => {
  say("a", 1, `${"Nothing here. ".repeat(300)}The cat is asleep.`);
  await reader.sync();
  const [found, ...rest] = await find("feline");
  assert.equal(rest.length, 0);
  assert.ok(found && found.start > 2000);
});

test("reads only new messages, also after a restart", async () => {
  say("a", 1, "The cat is asleep");
  await reader.sync();
  reader.close();
  reader = open();
  say("a", 2, "Send the invoice");
  await reader.sync();
  assert.deepEqual(worked, ["The cat is asleep", "Send the invoice"]);
  assert.equal((await find("feline")).length, 1);
});

test("leaves room for a question while it reads", async () => {
  for (let entry = 1; entry <= 3; entry++) say("a", entry, "The cat is asleep");
  let read = 0;
  setImmediate(() => {
    read = worked.length;
  });
  await reader.sync();
  assert.ok(read > 0 && read < 3, `asked after ${read} messages`);
});

test("forgets a removed message for good", async () => {
  say("a", 1, "The cat is asleep");
  await reader.sync();
  chats.exec("DELETE FROM messages");
  await reader.sync();
  assert.deepEqual(await find("feline"), []);
  const saved = new DatabaseSync(join(folder, "vectors.sqlite"), { readOnly: true });
  assert.equal(saved.prepare("SELECT count(*) AS n FROM pieces").get()?.n, 0);
  saved.close();
});

test("refuses chats in a format it doesn't know", () => {
  chats.exec("PRAGMA user_version = 3");
  assert.throws(open, /format \(3\)/);
});

test("refuses a download that is not the chosen file", async () => {
  const file = { name: "f", url: "data:text/plain,hello", sha256: "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824" };
  await download(folder, [file]);
  await assert.rejects(download(folder, [{ ...file, name: "g", url: "data:text/plain,hallo" }]), /not the file it should be/);
});

test("the downloaded runtime has the version of the package it needs", () => {
  const { dependencies } = JSON.parse(readFileSync(join(import.meta.dirname, "../package.json"), "utf8"));
  assert.ok(ONNX.includes(`@${dependencies["onnxruntime-common"]}/`));
});
