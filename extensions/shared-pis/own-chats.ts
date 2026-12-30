// Searches Pi Roam's saved messages. Pi Roam's own search needs every word to match. Here one word is enough.
import { DatabaseSync } from "node:sqlite";

export type Match = {
  readonly session: string;
  readonly entry: number;
  readonly role: "user" | "assistant";
  readonly at: number;
  readonly question?: string;
  readonly text: string;
};

export type Other = Pick<Match, "session" | "entry" | "at"> & { readonly about: string };

type Row = {
  rowid: number;
  session: string;
  conversation: string;
  entry: number;
  role: Match["role"];
  at: number;
  text: string;
  excerpt: string;
  about: string;
  prompt: number;
};

export type Message = Pick<Match, "entry" | "role" | "at" | "text">;

/** Pi Roam owns this file. Another format number means its layout changed. */
const FORMAT = 2;
const TEXT = 800;
const QUESTION = 120;
const ABOUT = 200;
const OTHERS = 5;
const CANDIDATES = 150;
const RANK_OFFSET = 60;
const PROMPT_WEIGHT = 0.5;
const NEIGHBOURS = 5;
const NEIGHBOUR_TEXT = 300;
const WHOLE = 40_000;

export function openChats(path: string): DatabaseSync {
  const chats = new DatabaseSync(path, { readOnly: true });
  const format = chats.prepare("PRAGMA user_version").get()?.user_version;
  if (format === FORMAT) return chats;
  chats.close();
  throw new Error(`Can't search: this Pi Roam saves chats in a new format (${format}). Update Loom.`);
}

export function sessionsWith(chats: DatabaseSync, queries: readonly string[]): string[] {
  const match = anyWord(queries.join(" "));
  if (!match) return [];
  return chats
    .prepare("SELECT DISTINCT m.session FROM message_search JOIN messages m ON m.rowid = message_search.rowid WHERE message_search MATCH ?")
    .all(match)
    .map(({ session }) => session as string);
}

export function searchChats(
  chats: DatabaseSync,
  { queries, sessions, limit }: { queries: readonly string[]; sessions: readonly string[]; limit: number },
): { matches: Match[]; others: Other[] } {
  const matching = chats.prepare(`
    SELECT m.rowid, m.session, m.conversation, m.entry, m.role, m.messageAt AS at, m.text, snippet(message_search, 0, '', '', '', 64) AS excerpt,
      snippet(message_search, 0, '', '', '…', 24) AS about,
      m.role = 'user' AND m.conversation <> (SELECT conversation FROM messages WHERE session = m.session ORDER BY entry LIMIT 1) AS prompt
    FROM message_search JOIN messages m ON m.rowid = message_search.rowid
    WHERE message_search MATCH ? AND m.session IN (SELECT value FROM json_each(?)) ORDER BY rank LIMIT ${CANDIDATES}`);
  const found = new Map<number, { row: Row; score: number }>();
  for (const query of new Set(queries)) {
    const match = anyWord(query);
    if (!match) continue;
    const rows = matching.all(match, JSON.stringify(sessions)) as unknown as Row[];
    rows.forEach((row, rank) => {
      const score = (found.get(row.rowid)?.score ?? 0) + (row.prompt ? PROMPT_WEIGHT : 1) / (RANK_OFFSET + rank);
      found.set(row.rowid, { row, score });
    });
  }
  const ranked = [...found.values()].sort((a, b) => b.score - a.score).map(({ row }) => row);
  const unique = firstOfEach(ranked, ({ text }) => text);
  const best = unique.slice(0, limit);
  const shown = new Set(best.map(({ session }) => session));
  const rest = firstOfEach(
    unique.filter(({ session }) => !shown.has(session)),
    ({ session }) => session,
  ).slice(0, OTHERS);
  const questionBefore = chats.prepare(
    "SELECT text FROM messages WHERE session = ? AND conversation = ? AND role = 'user' AND entry < ? ORDER BY entry DESC LIMIT 1",
  );
  return {
    matches: best.map(({ session, conversation, entry, role, at, text, excerpt }) => {
      const question = role === "assistant" ? questionBefore.get(session, conversation, entry)?.text : undefined;
      return {
        session,
        entry,
        role,
        at,
        ...(typeof question === "string" ? { question: cut(plain(question), 0, QUESTION) } : {}),
        text: around(plain(text), plain(excerpt)),
      };
    }),
    others: rest.map(({ session, entry, at, about }) => ({ session, entry, at, about: cut(plain(about).replace(/\s+/g, " "), 0, ABOUT) })),
  };
}

export function readChat(chats: DatabaseSync, { session, entry }: { session: string; entry: number }): Message[] {
  const side = (beside: string) => `SELECT * FROM (SELECT entry, role, messageAt AS at, text FROM messages
    WHERE session = $session AND conversation = (SELECT conversation FROM messages WHERE session = $session AND entry = $entry) AND entry ${beside})`;
  const rows = chats
    .prepare(`${side(`<= $entry ORDER BY entry DESC LIMIT ${NEIGHBOURS + 1}`)} UNION ALL ${side(`> $entry ORDER BY entry LIMIT ${NEIGHBOURS}`)} ORDER BY entry`)
    .all({ session, entry }) as unknown as Message[];
  return rows.map((row) => ({ ...row, text: cut(plain(row.text), 0, row.entry === entry ? WHOLE : NEIGHBOUR_TEXT) }));
}

function firstOfEach<T>(rows: readonly T[], keyOf: (row: T) => string): T[] {
  const seen = new Set<string>();
  return rows.filter((row) => !seen.has(keyOf(row)) && seen.add(keyOf(row)));
}

const CJK = "\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Hangul}\u30fc\uff70";
const BESIDE_CJK = new RegExp(`(?<=[${CJK}])(?=.)|(?<=.)(?=[${CJK}])`, "gu");

/** Pi Roam saves each Chinese, Japanese and Korean character as its own word, so these are split the same way. */
const term = (word: string) => (/^[a-z]{5,}$/i.test(word) ? `"${word.replace(/(ings?|ed|es|s|e)$/i, "")}"*` : `"${word.replace(BESIDE_CJK, "\u001f")}"`);

const anyWord = (query: string) =>
  query
    .match(/[\p{L}\p{N}\p{M}]+/gu)
    ?.map(term)
    .join(" OR ");

const plain = (text: string) => text.replaceAll("\ue000gap\ue000", "").replaceAll("\u001f", "");

const around = (text: string, excerpt: string) =>
  cut(text, Math.min(Math.max(0, text.indexOf(excerpt) - (TEXT - excerpt.length) / 2), Math.max(0, text.length - TEXT)), TEXT);

function cut(text: string, from: number, length: number): string {
  const start = Math.floor(from);
  return `${start > 0 ? "…" : ""}${text.slice(start, start + length)}${start + length < text.length ? "…" : ""}`;
}
