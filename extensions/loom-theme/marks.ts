// What the strip beside a chat marks, read from the stored entries of the whole chat. The page itself holds only the newest part.
//
// A place in the chat is counted in pixels from its start. Nobody has drawn the old part, so these are estimates.

import { arr, type EpochMs, int, method, num, obj, oneOf, opt, PersonId, Session, SessionId, type Static, str } from "@earendil-works/pi-roam/v1";
import { ConversationKey, inputAuthor, inputMentions, saidParts } from "@earendil-works/pi-roam/v1/harness";
import { PartyMention } from "@earendil-works/pi-roam/v1/mentions";
import { type ChatData, ChatEntry } from "@earendil-works/pi-roam/v1/sessions";
import type { EntryId, EntryRecord } from "@earendil-works/pi-roam/v1/worker";
import { gitCommands } from "./git-commands.ts";
import { themePlugin } from "./plugin.ts";

const TEXT_MAX = 80;
const URL_MAX = 500;

export const ChatMark = obj({
  kind: oneOf("message", "pull", "picture", "card", "commit", "push", "failed", "stopped", "summary"),
  entry: int<EntryId>({ min: 1 }),
  /** Its middle. */
  place: num({ min: 0 }),
  /** What the message says, or the first line of the error or commit, or the number of the pull request. */
  text: str({ max: TEXT_MAX }),
  url: opt(str({ max: URL_MAX })),
  /** How many pictures or commits this mark stands for. */
  count: opt(int({ min: 1 })),
  /** Of a message by a person. */
  said: opt(
    obj({
      by: PersonId,
      tags: arr(PersonId),
      length: int({ min: 0 }),
      at: num<EpochMs>(),
      /** When the entry before it came. */
      since: opt(num<EpochMs>()),
    }),
  ),
});
export type ChatMark = Static<typeof ChatMark>;

export const MarksOfChat = obj({
  marks: arr(ChatMark),
  /** Where each message and answer starts. Pi can go to these. */
  starts: arr(obj({ entry: int<EntryId>({ min: 1 }), place: num({ min: 0 }) })),
  length: num({ min: 0 }),
});
export type MarksOfChat = Static<typeof MarksOfChat>;

export const ChatMarks = themePlugin.remote("chat-marks", {
  version: 1,
  params: { session: SessionId },
  hostAddress: ({ session }) => Session({ session }),
  admission: obj({}),
  state: {},
  methods: { find: method(obj({ conversation: ConversationKey }), MarksOfChat) },
  ticks: { read: { gives: ["find"] } },
});

/** Roughly how high Pi draws things, in pixels. */
const HIGH = { bubble: 60, answer: 40, line: 24, step: 40, card: 300, marker: 40, picture: 120 };
/** Pi folds a longer message. */
const LINES_MAX = 4;
const LINE = 80;
const CARDS = new Set(["yassimba.genui.card", "howaboua.cards.card"]);
const PICTURE = /\.(?:png|jpe?g|gif|webp)$/i;
const PULL = /https:\/\/[^/\s)\]>"'`]+\/[^\s)\]>"'`]+?\/(?:pull|merge_requests)\/(\d+)/g;
/** Links in here are no links in the chat. */
const CODE = /^ {0,3}(`{3,}|~{3,})[\s\S]*?^ {0,3}\1|`[^`\n]+`/gm;

type Part = { readonly type: string; readonly text?: string };
type Nested = { readonly name: string; readonly args: string };

const linesOf = (text: string) => text.split("\n").reduce((sum, line) => sum + Math.ceil(line.length / LINE), 0);
const firstLine = (text: string) => (text.trim().split("\n")[0] ?? "").slice(0, TEXT_MAX);
const textOf = (parts: readonly Part[]) => parts.flatMap(({ type, text }) => (type === "text" && text ? [text] : [])).join("\n\n");

/** Reads the entries of one chat, from the oldest to the newest. */
export class MarkReader {
  /** The newest entry it read. */
  last = 0;
  readonly #marks: ChatMark[] = [];
  readonly #starts: { entry: EntryId; place: number }[] = [];
  readonly #commands = new Map<string, string>();
  readonly #pulls = new Set<string>();
  #length = 0;
  #since: EpochMs | undefined;
  /** Whether the last thing in the chat is a line about work. Pi adds more work to that line. */
  #working = false;

  marks(): MarksOfChat {
    return { marks: this.#marks, starts: this.#starts, length: this.#length };
  }

  take(entry: EntryRecord): void {
    if (entry.id <= this.last) return;
    this.last = entry.id;
    if (entry.kind === "pi.system") return;
    const message = entry.model?.[0];
    const author = inputAuthor(entry);
    if (ChatEntry.is(entry)) {
      const { author: by, said, mentions, sentAt } = entry.data as ChatData;
      this.#message(entry, [{ type: "text", text: said }], sentAt, by.person, mentions);
    } else if (author) {
      const content = message?.role === "user" && Array.isArray(message.content) ? (message.content as readonly Part[]) : [];
      this.#message(
        entry,
        saidParts(content, entry),
        message?.timestamp as EpochMs | undefined,
        author.kind === "person" ? author.person : undefined,
        inputMentions(entry),
      );
    } else if (entry.kind === "pi.compaction" || entry.kind === "pi.reset") this.#block(entry, "summary", HIGH.marker);
    else if (CARDS.has(entry.kind)) {
      this.#start(entry);
      this.#block(entry, "card", HIGH.card);
    } else if (message?.role === "assistant") this.#answer(entry, message);
    else if (message?.role === "toolResult") this.#result(entry, message);
    if (message?.timestamp) this.#since = message.timestamp as EpochMs;
  }

  #start({ id }: EntryRecord) {
    this.#starts.push({ entry: id, place: this.#length });
    this.#working = false;
  }

  /** `down`: how far down its block the mark is, as a part of it. */
  #block({ id }: EntryRecord, kind: ChatMark["kind"], high: number, more: Partial<ChatMark> = {}, down = 0.5) {
    this.#marks.push({ kind, entry: id, place: this.#length + high * down, text: "", ...more });
    this.#length += high;
    this.#working = false;
  }

  #message(
    entry: EntryRecord,
    parts: readonly Part[],
    at: EpochMs | undefined,
    by: PersonId | undefined,
    mentions: readonly { type: string; subject: unknown; at: number }[],
  ) {
    this.#start(entry);
    const text = textOf(parts);
    const pictures = parts.filter(({ type }) => type === "image").length;
    const high = HIGH.bubble + Math.min(LINES_MAX, linesOf(text)) * HIGH.line + pictures * HIGH.picture;
    if (pictures > 0) this.#picture(entry, pictures, high);
    if (by === undefined || at === undefined) {
      this.#length += high;
      return;
    }
    const tags = mentions.flatMap(({ type, subject, at: start }) => {
      const quoted = /^ {0,3}>/.test(text.slice(text.lastIndexOf("\n", start - 1) + 1, start + 1));
      const { kind, person } = (subject ?? {}) as { kind?: string; person?: PersonId };
      return type === PartyMention.name && kind === "person" && person && !quoted ? [person] : [];
    });
    const own = text.replace(/^ {0,3}>.*$/gm, "").trim();
    this.#block(entry, "message", high, {
      text: own.slice(0, TEXT_MAX),
      said: { by, tags, length: own.length, at, ...(this.#since !== undefined && { since: this.#since }) },
    });
    this.#since = at;
  }

  #answer(entry: EntryRecord, message: { readonly content: readonly unknown[]; readonly stopReason?: string; readonly errorMessage?: string }) {
    const parts = message.content as readonly (Part & { id?: string; name?: string; arguments?: { command?: unknown } })[];
    const text = textOf(parts);
    if (text.trim() !== "") {
      this.#start(entry);
      this.#length += HIGH.answer + linesOf(text) * HIGH.line;
      // An agent repeats a link in most of its answers. Its first place counts, at the end, where agents put it.
      for (const [url, number = ""] of text.replace(CODE, "").matchAll(PULL)) {
        if (this.#pulls.has(url) || url.length > URL_MAX) continue;
        this.#pulls.add(url);
        this.#marks.push({ kind: "pull", entry: entry.id, place: this.#length, text: number, url });
      }
    }
    for (const { type, id, name, arguments: args } of parts)
      if (type === "toolCall" && id && name === "bash" && typeof args?.command === "string") this.#commands.set(id, args.command);
    if (parts.some(({ type }) => type !== "text")) this.#work();
    if (message.stopReason === "aborted") this.#block(entry, "stopped", HIGH.marker);
    if (message.stopReason === "error") this.#block(entry, "failed", HIGH.marker, { text: firstLine(message.errorMessage ?? "") });
  }

  #work() {
    if (!this.#working) this.#length += HIGH.step;
    this.#working = true;
  }

  #result(entry: EntryRecord, message: { readonly toolCallId: string; readonly content: readonly Part[]; readonly details?: unknown }) {
    this.#work();
    const nested = (message.details as { calls?: readonly Nested[] } | undefined)?.calls ?? [];
    const command = this.#commands.get(message.toolCallId);
    this.#commands.delete(message.toolCallId);
    const commands = [...(command === undefined ? [] : [command]), ...nested.flatMap(({ name, args }) => (name === "bash" ? [argument(args, "command")] : []))];
    for (const git of commands.flatMap(gitCommands)) this.#git(entry, git.kind, git.subject.slice(0, TEXT_MAX));
    const given = message.content.filter(({ type }) => type === "image").length;
    // A script can also give the agent a picture that it read.
    const pictures = Math.max(given, nested.filter(({ name, args }) => name === "read" && PICTURE.test(argument(args, "path"))).length);
    if (pictures > 0) this.#picture(entry, pictures);
  }

  /** A mark of this kind in the line about work that is now the last thing in the chat. */
  #sameLine(kind: ChatMark["kind"]) {
    const from = this.#length - HIGH.step;
    return this.#working ? this.#marks.findLastIndex((mark) => mark.kind === kind && mark.place >= from) : -1;
  }

  #picture({ id }: EntryRecord, count: number, high = 0) {
    const at = high ? -1 : this.#sameLine("picture");
    const before = this.#marks[at];
    if (before) this.#marks[at] = { ...before, count: (before.count ?? 1) + count };
    else this.#marks.push({ kind: "picture", entry: id, place: high ? this.#length + high / 2 : this.#length - HIGH.step / 2, text: "", count });
  }

  #git({ id }: EntryRecord, kind: "commit" | "push", subject: string) {
    // A check refused the commit, and the agent tried again.
    const refused = kind === "commit" && subject !== "" ? this.#marks.findIndex((mark) => mark.kind === kind && mark.text === subject && !mark.count) : -1;
    if (refused >= 0) this.#marks.splice(refused, 1);
    const at = this.#sameLine(kind);
    const before = this.#marks[at];
    if (before) this.#marks[at] = { ...before, count: (before.count ?? 1) + 1, text: subject || before.text };
    else this.#marks.push({ kind, entry: id, place: this.#length - HIGH.step / 2, text: subject });
  }
}

/** Pi cuts long arguments of a call in a script, and then they are no JSON anymore. */
function argument(args: string, name: string): string {
  try {
    const value = (JSON.parse(args) as Record<string, unknown>)[name];
    return typeof value === "string" ? value : "";
  } catch {
    const start = args.indexOf(`"${name}":"`);
    return start < 0 ? "" : args.slice(start + name.length + 4).replace(/\\([n"\\])/g, (_all, letter) => (letter === "n" ? "\n" : letter));
  }
}
