// Finds messages by what they are about. It reads the messages Pi Roam saves, keeps a vector of every piece of them, and
// has Orama compare those with a question's.
import { DatabaseSync } from "node:sqlite";
import { create, insert, remove, search } from "@orama/orama";

const PIECE = 1500;
const STEP = 1300;
/** How many pieces each wording brings, and how slowly one counts for less further down. */
const CANDIDATES = 50;
const RANK_OFFSET = 60;
/** Pieces that point further away from the question than this are about something else. */
const SIMILARITY = 0.5;

const idOf = ({ session, entry, start }) => `${session}:${entry}:${start}`;

export class Reader {
  #chats;
  #saved;
  #model;
  #pieces;
  /** The start of each read message's pieces, and its length when it was read. */
  #read = new Map();

  /** `chats` is Pi Roam's file, in the given `format`; `saved` is ours, so that a restart reads only what is new. */
  constructor({ chats, format, saved, model, size }) {
    this.#chats = new DatabaseSync(chats, { readOnly: true });
    const found = this.#chats.prepare("PRAGMA user_version").get()?.user_version;
    if (found !== format) {
      this.#chats.close();
      throw new Error(`session-meaning: this Pi Roam saves chats in a format (${found}) that Loom can't read yet`);
    }
    this.#saved = new DatabaseSync(saved, { timeout: 5_000 });
    this.#saved.exec(`PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS pieces (session TEXT NOT NULL, entry INTEGER NOT NULL, start INTEGER NOT NULL, length INTEGER NOT NULL,
        vector BLOB NOT NULL, PRIMARY KEY (session, entry, start)) STRICT, WITHOUT ROWID;`);
    this.#model = model;
    this.#pieces = create({ schema: { session: "enum", vector: `vector[${size}]` } });
    for (const { session, entry, start, length, vector } of this.#saved.prepare("SELECT * FROM pieces").iterate())
      this.#add({ session, entry, start }, length, new Float32Array(new Uint8Array(vector).buffer));
  }

  close() {
    this.#chats.close();
    this.#saved.close();
  }

  /** Reads the messages that are new, the newest first, and forgets those that are gone. */
  async sync() {
    const messages = this.#chats.prepare("SELECT session, entry, length(text) AS length FROM messages ORDER BY messageAt DESC").all();
    const now = new Map(messages.map((message) => [`${message.session}:${message.entry}`, message]));
    for (const [key, { length }] of this.#read) if (now.get(key)?.length !== length) this.#forget(key);
    const text = this.#chats.prepare("SELECT text FROM messages WHERE session = ? AND entry = ?");
    const save = this.#saved.prepare("INSERT OR REPLACE INTO pieces (session, entry, start, length, vector) VALUES (?, ?, ?, ?, ?)");
    for (const [key, { session, entry, length }] of now) {
      if (this.#read.has(key)) continue;
      const said = text.get(session, entry)?.text;
      if (said === undefined) continue;
      const pieces = [];
      for (let start = 0; start === 0 || start + PIECE - STEP < said.length; start += STEP) {
        pieces.push({ session, entry, start, vector: await this.#model.message(said.slice(start, start + PIECE)) });
        // The model never lets go of the thread by itself, so a question would wait until everything is read.
        await new Promise((next) => setImmediate(next));
      }
      this.#saved.exec("BEGIN");
      for (const { start, vector } of pieces) save.run(session, entry, start, length, new Uint8Array(vector.buffer));
      this.#saved.exec("COMMIT");
      for (const { vector, ...place } of pieces) this.#add(place, length, vector);
    }
  }

  /** The messages in `sessions` that are about the same as the wordings, the best first. */
  async search({ queries, sessions, limit }) {
    const found = new Map();
    for (const query of queries) {
      const { hits } = await search(this.#pieces, {
        mode: "vector",
        vector: { value: Array.from(await this.#model.question(query)), property: "vector" },
        where: { session: { in: sessions } },
        similarity: SIMILARITY,
        limit: CANDIDATES,
      });
      const seen = new Set();
      for (const { document } of hits) {
        const key = `${document.session}:${document.entry}`;
        if (seen.has(key)) continue;
        const { session, entry, start } = found.get(key) ?? document;
        found.set(key, { session, entry, start, score: (found.get(key)?.score ?? 0) + 1 / (RANK_OFFSET + seen.size) });
        seen.add(key);
      }
    }
    return [...found.values()]
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
      .map(({ session, entry, start }) => ({ session, entry, start }));
  }

  #add(place, length, vector) {
    const key = `${place.session}:${place.entry}`;
    const read = this.#read.get(key) ?? { length, starts: [] };
    read.starts.push(place.start);
    this.#read.set(key, read);
    insert(this.#pieces, { id: idOf(place), ...place, vector: Array.from(vector) });
  }

  #forget(key) {
    const [session, entry] = key.split(":");
    for (const start of this.#read.get(key).starts) remove(this.#pieces, idOf({ session, entry, start }));
    this.#saved.prepare("DELETE FROM pieces WHERE session = ? AND entry = ?").run(session, Number(entry));
    this.#read.delete(key);
  }
}
