// Searches the messages Pi Roam saves of every chat. Pi Roam's own search wants every word of a query in one message;
// here any word counts, so a question in other words than the chat's still finds it.
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

/** Up to a few wordings of one question, and the sessions to search. */
export type Question = { readonly queries: readonly string[]; readonly sessions: readonly string[]; readonly limit: number };
/** A message about the same as a question, and where in it that starts. */
export type Found = { readonly session: string; readonly entry: number; readonly start: number };

export type Match = {
  readonly session: string;
  readonly entry: number;
  readonly role: "user" | "assistant";
  readonly at: number;
  /** For an answer, the start of the question before it. */
  readonly question?: string;
  /** The message, or the part around the match when it is long. */
  readonly text: string;
};

type Row = { rowid: number; session: string; conversation: string; entry: number; role: Match["role"]; at: number; text: string; excerpt: string };

/** The file belongs to Pi Roam's own search. In another format its text may mean something else. */
export const FORMAT = 2;
const TEXT = 1500;
const QUESTION = 300;
/** How many messages each wording brings, and how slowly one counts for less further down. */
export const CANDIDATES = 50;
const RANK_OFFSET = 60;

export const chatsIn = (dataDir: string) => join(dataDir, "server", "search.sqlite");

/** Opens Pi Roam's saved chats. It never writes to them. */
export function openChats(path: string): DatabaseSync {
  const chats = new DatabaseSync(path, { readOnly: true });
  const format = chats.prepare("PRAGMA user_version").get()?.user_version;
  if (format === FORMAT) return chats;
  chats.close();
  throw new Error(`session-search: this Pi Roam saves chats in a format (${format}) that Loom can't read yet`);
}

export function savedSessions(chats: DatabaseSync): string[] {
  return chats
    .prepare("SELECT DISTINCT session FROM messages")
    .all()
    .map(({ session }) => session as string);
}

/** The sessions with a message that matches any of the wordings. */
export function sessionsWith(chats: DatabaseSync, queries: readonly string[]): string[] {
  const match = anyWord(queries.join(" "));
  if (!match) return [];
  return chats
    .prepare("SELECT DISTINCT m.session FROM message_search JOIN messages m ON m.rowid = message_search.rowid WHERE message_search MATCH ?")
    .all(match)
    .map(({ session }) => session as string);
}

const FIELDS = "m.rowid, m.session, m.conversation, m.entry, m.role, m.messageAt AS at, m.text";

/**
 * The messages in `sessions` that match the wordings best. `alike` are those that another search found by their meaning,
 * the best first: a message that both find comes first.
 */
export function searchChats(chats: DatabaseSync, { queries, sessions, limit }: Question, alike: readonly Found[] = []): Match[] {
  const matching = chats.prepare(`
    SELECT ${FIELDS}, snippet(message_search, 0, '', '', '', 64) AS excerpt
    FROM message_search JOIN messages m ON m.rowid = message_search.rowid
    WHERE message_search MATCH ? AND m.session IN (SELECT value FROM json_each(?)) ORDER BY rank LIMIT ${CANDIDATES}`);
  const byWords = combined(
    [...new Set(queries)].map((query) => {
      const match = anyWord(query);
      return match ? (matching.all(match, JSON.stringify(sessions)) as unknown as Row[]) : [];
    }),
  );
  const message = chats.prepare(`SELECT ${FIELDS} FROM messages m WHERE m.session = ? AND m.entry = ?`);
  const byMeaning = alike.flatMap(({ session, entry, start }) => {
    const row = sessions.includes(session) ? (message.get(session, entry) as unknown as Row | undefined) : undefined;
    return row ? [{ ...row, excerpt: row.text.slice(start, start + TEXT) }] : [];
  });
  const asked = chats.prepare("SELECT text FROM messages WHERE session = ? AND conversation = ? AND role = 'user' AND entry < ? ORDER BY entry DESC LIMIT 1");
  return (byMeaning.length ? combined([byWords, byMeaning]) : byWords).slice(0, limit).map(({ session, conversation, entry, role, at, text, excerpt }) => {
    const question = role === "assistant" ? asked.get(session, conversation, entry)?.text : undefined;
    return {
      session,
      entry,
      role,
      at,
      ...(typeof question === "string" ? { question: cut(plain(question), 0, QUESTION) } : {}),
      text: around(plain(text), plain(excerpt)),
    };
  });
}

/** One list out of several, each with its best first. What more of them have near the top comes first. */
function combined(lists: readonly (readonly Row[])[]): Row[] {
  const found = new Map<number, { row: Row; score: number }>();
  for (const list of lists)
    list.forEach((row, rank) => {
      const before = found.get(row.rowid);
      found.set(row.rowid, { row: before?.row ?? row, score: (before?.score ?? 0) + 1 / (RANK_OFFSET + rank) });
    });
  return [...found.values()].sort((a, b) => b.score - a.score).map(({ row }) => row);
}

const CJK = "\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Hangul}\u30fc\uff70";
const BESIDE_CJK = new RegExp(`(?<=[${CJK}])(?=.)|(?<=.)(?=[${CJK}])`, "gu");

/**
 * A word as the index finds it. A long one goes without its ending, so that "skills" also finds "skill". Pi Roam saves
 * each Chinese, Japanese or Korean character as a word of its own, with a mark between them.
 */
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
