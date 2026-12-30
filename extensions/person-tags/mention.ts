import { obj, opt, SessionId, type Static, str } from "@earendil-works/pi-roam/v1";
import { defineMentionType, rankLabel } from "@earendil-works/pi-roam/v1/mentions";
import type { Expanded } from "@earendil-works/pi-roam/v1/worker/mentions";
import { message, NAME_MAX } from "./contract.ts";
import type { Tag } from "./inbox.ts";
import { personTags } from "./plugin.ts";

const TaggedSession = obj({
  ...message,
  session: SessionId,
  /** The shared Pi it is on; none for a session here. */
  pi: opt(str({ min: 1, max: 100 })),
  by: str({ max: NAME_MAX }),
});
/** A session and the message in it that tagged someone: what an agent needs to pick it up. */
export type TaggedSession = Static<typeof TaggedSession>;
/** The mention Shared sessions has for one on another Pi. This plugin is also built without that one's files. */
export const SHARED_SESSION = "yassimba.shared-pis.session";
export const TaggedSessionMention = defineMentionType(personTags.id("tagged-session"), TaggedSession);

/** Few enough to leave people room in the group they share, which shows five. */
const SHOWN = 3;
/** Pi's scores: from here up, words match and not just letters in order. The best is 100. */
const WORDS = 50;
const FIRST = 200;
const LAST = 0.5;

export type TaggedItem = { key: string; subject: TaggedSession; label: string; hint: string; score: number };

/** The sessions of `tags` for `query`, the newest tag first: above everyone by its name, below them by who tagged. */
export function taggedItems(tags: readonly Tag[], query: string, own?: SessionId): TaggedItem[] {
  const words = query.trim();
  const seen = new Set(own ? [own] : []);
  const items: TaggedItem[] = [];
  for (const { session, message, from } of tags.toSorted((a, b) => b.raisedAt - a.raisedAt)) {
    if (!from?.name || seen.has(session)) continue;
    const first = !words || rankLabel(words, from.name) >= WORDS;
    if (!first && rankLabel(words, from.by) < WORDS) continue;
    seen.add(session);
    const { name, by, pi } = from;
    const subject = { ...message, session, by, ...(pi ? { pi } : {}) };
    items.push({ key: session, subject, label: name, hint: `${by} tagged you`, score: (first ? FIRST : LAST) - items.length / 1000 });
  }
  return items.sort((a, b) => b.score - a.score).slice(0, SHOWN);
}

/** What an agent gets of a tagged session: `there`, what it may read of the session, and the message that tagged. */
export function withTag({ by, conversation, entry, text }: TaggedSession, there: Expanded | undefined): Expanded {
  const tag = `${by} asked for attention there, in entry ${entry} of conversation ${conversation}:\n${JSON.stringify(text)}`;
  if (there?.kind === "expanded") return { ...there, content: [...there.content, { type: "text", text: tag }] };
  const why = there?.reason ?? "the plugin that reads it is off";
  return { kind: "expanded", attributes: [], content: [{ type: "text", text: `${tag}\nThe session itself was not read: ${why}.` }] };
}
