import { type Context, checkValue, reportError, type SessionId } from "@earendil-works/pi-roam/v1";
import { conversationKey, INPUT_ENTRY, inputAuthor, inputMentions, type SentMention, saidParts } from "@earendil-works/pi-roam/v1/harness";
import { PartyMention, PartySubject } from "@earendil-works/pi-roam/v1/mentions";
import { type ChatData, ChatEntry } from "@earendil-works/pi-roam/v1/sessions";
import { type ConversationRecord, defineDoc, type EntryId, type EntryRecord } from "@earendil-works/pi-roam/v1/worker";
import type { OpenHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { type Tags, TEXT_MAX } from "./contract.ts";
import { personTags } from "./plugin.ts";
import { afterAts } from "./typed.ts";

const PAGE = 32;
const NEW_FOR = 60 * 60_000;

export const isNewSession = (session: SessionId) => Date.now() - Number.parseInt(session.replace("-", "").slice(0, 12), 16) < NEW_FOR;

export const TagsSentDoc = defineDoc<{ through: number }>({
  kind: personTags.id("tags-sent"),
  version: 1,
  scope: "session",
  initial: () => ({ through: 0 }),
  checkpointWhen: () => true,
});

type Cursor = Parameters<Parameters<Parameters<OpenHarness["durable"]["commit"]>[0]>[0]["scanEntries"]>[2];

export async function sendUnsentTags(
  durable: OpenHarness["durable"],
  { send, isNew, firstLive }: { send: (tags: Tags) => Promise<unknown>; isNew: boolean; firstLive: () => number | undefined },
  ctx: Context,
): Promise<void> {
  const sent = await durable.snapshot(TagsSentDoc, ctx);
  const { conversations, newest } = await conversationsOf(durable, ctx);
  const through = sent?.through ?? (isNew ? 0 : Math.min(newest, (firstLive() ?? Number.POSITIVE_INFINITY) - 1));
  let firstUnsent = newest + 1;
  for (const { id } of conversations) {
    const entries = { conversationId: id, minEntryId: (through + 1) as EntryId, maxEntryId: newest as EntryId, order: "ascending" } as const;
    for (let cursor: Cursor; through < newest; ) {
      const page = await durable.commit((tx) => tx.scanEntries(entries, PAGE, cursor), ctx);
      for (const entry of page.items) {
        const tags = entry.conversationId === id ? tagsOf(entry) : undefined;
        if (!tags) continue;
        await send(tags).catch((error) => {
          firstUnsent = Math.min(firstUnsent, entry.id);
          reportError("person-tags: can't deliver a tag", error, ctx);
        });
      }
      if (!page.next) break;
      cursor = page.next;
    }
  }
  if (sent?.through === firstUnsent - 1) return;
  await durable.commit(async (tx) => {
    (await tx.doc(TagsSentDoc)).through = firstUnsent - 1;
  }, ctx);
}

async function conversationsOf(durable: OpenHarness["durable"], ctx: Context) {
  const conversations: ConversationRecord[] = [];
  let newest = 0;
  for (let cursor: Cursor; ; ) {
    const next = await durable.commit(async (tx) => {
      const page = await tx.scanConversations({}, PAGE, cursor);
      conversations.push(...page.items);
      for (const { id } of page.items) newest = Math.max(newest, (await tx.latestEntryId(id)) ?? 0);
      return page.next;
    }, ctx);
    if (!next) return { conversations, newest };
    cursor = next;
  }
}

export function tagsOf(entry: EntryRecord): Tags | undefined {
  const said = messageOf(entry);
  if (!said) return undefined;
  const to = new Set(
    said.mentions.flatMap(({ type, subject }) =>
      type === PartyMention.name && checkValue(PartySubject, subject) === undefined && (subject as PartySubject).kind === "person"
        ? [(subject as Extract<PartySubject, { kind: "person" }>).person]
        : [],
    ),
  );
  to.delete(said.by);
  const typed = afterAts(said.mentions.reduce((text, { label }) => text.replaceAll(`@${label}`, " "), said.text)).map(({ typed }) => typed);
  if (to.size === 0 && typed.length === 0) return undefined;
  // A reply starts with a quote of the message it answers. The Inbox shows what the person wrote.
  const text = said.text.replace(/^(?:>.*\n+)+/, "").trim() || said.text.trim();
  return {
    conversation: conversationKey(entry.conversationId),
    entry: entry.id,
    text: text.length > TEXT_MAX ? `${text.slice(0, TEXT_MAX - 1).toWellFormed()}…` : text,
    by: said.by,
    to: [...to],
    typed,
  };
}

type Mention = Pick<SentMention, "type" | "subject" | "label">;

function messageOf(entry: EntryRecord) {
  if (entry.kind === ChatEntry.kind) {
    const { author, said, mentions } = entry.data as ChatData;
    return { by: author.person, text: said, mentions: mentions as readonly Mention[] };
  }
  const author = entry.kind === INPUT_ENTRY ? inputAuthor(entry) : undefined;
  const message = entry.model?.[0];
  if (author?.kind !== "person" || message?.role !== "user" || typeof message.content === "string") return undefined;
  const text = saidParts(message.content, entry).flatMap((part) => (part.type === "text" ? [part.text] : []));
  return { by: author.person, text: text.join("\n"), mentions: inputMentions(entry) };
}
