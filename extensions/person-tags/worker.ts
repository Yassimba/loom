import { checkValue, contribute, defineFacet, reportError, untilAborted } from "@earendil-works/pi-roam/v1";
import { conversationKey, INPUT_ENTRY, inputAuthor, inputMentions, type SentMention, saidParts } from "@earendil-works/pi-roam/v1/harness";
import { PartyMention, PartySubject } from "@earendil-works/pi-roam/v1/mentions";
import { type ChatData, ChatEntry, SessionMention } from "@earendil-works/pi-roam/v1/sessions";
import { type EntryRecord, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { type OpenHarness, SessionHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { MentionExpanders, mentionExpander } from "@earendil-works/pi-roam/v1/worker/mentions";
import { TagFeed, type Tags, TEXT_MAX } from "./contract.ts";
import { SHARED_SESSION, TaggedSessionMention, withTag } from "./mention.ts";
import { personTags } from "./plugin.ts";

// Reports each message that tags people to the server, as the session stores it, and tells the agent what a tagged
// session in a message is.
export default defineFacet((host) => {
  contribute(host, personTags.id("tagged-session"), (self) => {
    const expanders = self.registry(MentionExpanders);
    mentionExpander(self, TaggedSessionMention, {
      ids: ({ session, pi }) => [...(pi ? [["pi", pi] as const] : []), ["session", session]],
      // The message comes along with the mention, also when the agent may not open its session.
      available: () => ({ kind: "readable" }),
      expand: async (subject, at, budget, ctx) => {
        const { session, pi } = subject;
        const type = pi ? SHARED_SESSION : SessionMention.name;
        return withTag(subject, await expanders.value?.get(type)?.value.worker.expand(pi ? { pi, session } : { session }, at, budget, ctx));
      },
    });
  });
  contribute(host, personTags.id("tag-watcher"), (self) => {
    const runtime = self.registry(WorkerRuntime);
    const harness = self.registry(SessionHarness);
    self.onLive(async (ctx) => {
      const feed = runtime.value.host.hold(TagFeed, {}, ctx);
      let watching: { detach(): void } | undefined;
      const watch = (open: OpenHarness | undefined) => {
        watching?.detach();
        // shortcut: a crash between a message's commit and this report loses its tag; keep a bookmark, as Roam's search does, if that happens.
        watching = open?.durable.observeCommits({
          advance: ({ changes }) => {
            for (const change of changes) {
              const tags = change.type === "entry" ? tagsOf(change.value) : undefined;
              if (tags) void feed.tagged(tags, ctx).catch((error) => reportError("person-tags: a tag was not delivered", error, ctx));
            }
          },
          end: () => {},
        });
      };
      const opened = await harness.watch(ctx);
      opened.start(async () => watch(harness.value));
      watch(harness.value);
      try {
        await untilAborted(ctx);
      } finally {
        watching?.detach();
        await opened.stop();
        feed.release();
      }
    });
  });
});

/** Whom a stored message tags; `undefined` for an entry that is no person's message, or one that tags nobody else. */
function tagsOf(entry: EntryRecord): Tags | undefined {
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
  if (to.size === 0) return undefined;
  const text = said.text.trim();
  return {
    conversation: conversationKey(entry.conversationId),
    entry: entry.id,
    text: text.length > TEXT_MAX ? `${text.slice(0, TEXT_MAX - 1).toWellFormed()}…` : text,
    by: said.by,
    to: [...to],
  };
}

type Mention = Pick<SentMention, "type" | "subject">;

/** Roam stores a message to people apart from one to the agent. */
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
