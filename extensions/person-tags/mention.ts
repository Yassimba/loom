import { obj, opt, SessionId, type Static, str } from "@earendil-works/pi-roam/v1";
import { defineMentionType, rankLabel } from "@earendil-works/pi-roam/v1/mentions";
import type { Expanded } from "@earendil-works/pi-roam/v1/worker/mentions";
import { message, NAME_MAX } from "./contract.ts";
import type { Tag } from "./inbox.ts";
import { personTags } from "./plugin.ts";

const TaggedSession = obj({
  ...message,
  session: SessionId,
  pi: opt(str({ min: 1, max: 100 })),
  by: str({ max: NAME_MAX }),
});
export type TaggedSession = Static<typeof TaggedSession>;
export const SHARED_SESSION = "yassimba.shared-pis.session";
export const TaggedSessionMention = defineMentionType(personTags.id("tagged-session"), TaggedSession);

const SHOWN = 3;
/** Pi scores matches up to 100. From 50, whole words match, not only letters in order. */
const WORDS = 50;
const ABOVE_PEOPLE = 200;
const BELOW_PEOPLE = 0.5;

export type TaggedItem = { key: string; subject: TaggedSession; label: string; hint: string; score: number };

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
    items.push({ key: session, subject, label: name, hint: `${by} tagged you`, score: (first ? ABOVE_PEOPLE : BELOW_PEOPLE) - items.length / 1000 });
  }
  return items.sort((a, b) => b.score - a.score).slice(0, SHOWN);
}

export function withTag({ by, conversation, entry, text }: TaggedSession, there: Expanded | undefined): Expanded {
  const tag = `${by} asked for attention there, in entry ${entry} of conversation ${conversation}:\n${JSON.stringify(text)}`;
  if (there?.kind === "expanded") return { ...there, content: [...there.content, { type: "text", text: tag }] };
  const why = there?.reason ?? "the plugin that reads it is off";
  return { kind: "expanded", attributes: [], content: [{ type: "text", text: `${tag}\nThe session itself was not read: ${why}.` }] };
}
