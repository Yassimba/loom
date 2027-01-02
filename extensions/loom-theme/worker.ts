import { type Context, defineFacet, invalid, until } from "@earendil-works/pi-roam/v1";
import { type ConversationKey, conversationId } from "@earendil-works/pi-roam/v1/harness";
import { admitBySessionAccess, type EntryId } from "@earendil-works/pi-roam/v1/worker";
import { SessionHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { ChatMarks, MarkReader, type MarksOfChat } from "./marks.ts";

/** Small, because each entry comes with the bytes of its images. */
const PAGE = 50;

export default defineFacet((host) => {
  /** Kept while the chat is awake, so that a read takes only what is new. */
  const readers = new Map<ConversationKey, { readonly marks: MarkReader; busy: Promise<unknown> }>();
  host.serve(
    ChatMarks,
    (_params, _principal, _admitted, self) => {
      const harness = self.registry(SessionHarness);
      const read = async (key: ConversationKey, marks: MarkReader, ctx: Context): Promise<MarksOfChat> => {
        const open = (await until(harness, (each) => each !== undefined, ctx))?.durable;
        const chat = await open?.conversation(conversationId(key), ctx);
        if (!chat) throw invalid("args", `loom-theme: this session has no conversation ${key}`);
        const query = { order: "ascending", minEntryId: (marks.last + 1) as EntryId } as const;
        let page = await chat.entries(query, PAGE, undefined, ctx);
        for (;;) {
          for (const entry of page.items) marks.take(entry);
          if (page.next === undefined) return marks.marks();
          page = await chat.entries(query, PAGE, page.next, ctx);
        }
      };
      return {
        find: ({ conversation }, ctx) => {
          const reader = readers.get(conversation) ?? { marks: new MarkReader(), busy: Promise.resolve() };
          readers.set(conversation, reader);
          // One at a time: two readers of the same chat would each take only a part of the entries.
          const result = reader.busy.then(() => read(conversation, reader.marks, ctx));
          reader.busy = result.catch(() => undefined);
          return result;
        },
      };
    },
    { admit: admitBySessionAccess(ChatMarks) },
  );
});
