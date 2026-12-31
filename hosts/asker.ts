import type { Context, PersonId } from "@earendil-works/pi-roam/v1";
import { inputAuthor } from "@earendil-works/pi-roam/v1/harness";
import type { ConversationId, EntryRecord } from "@earendil-works/pi-roam/v1/worker";

export type ConversationApi = { readonly conversationId: ConversationId; commit<T>(run: (tx: Scan) => Promise<T>, context: Context): Promise<T> };
type Scan = {
  scanEntries(query: { conversationId: ConversationId; maxEntryId?: EntryRecord["id"] }, limit: number): Promise<{ items: readonly EntryRecord[] }>;
};

export function asker(api: ConversationApi, context: Context): Promise<PersonId | null> {
  return api.commit(async (tx) => {
    let maxEntryId: EntryRecord["id"] | undefined;
    for (;;) {
      const { items } = await tx.scanEntries({ conversationId: api.conversationId, ...(maxEntryId === undefined ? {} : { maxEntryId }) }, 100);
      const found = askerIn(items);
      if (found !== undefined) return found;
      const last = items.at(-1);
      if (!last) return null;
      maxEntryId = (last.id - 1) as EntryRecord["id"];
    }
  }, context);
}

export function askerIn(entries: readonly EntryRecord[]): PersonId | null | undefined {
  const author = entries.map(inputAuthor).find((found) => found !== undefined);
  return author?.kind === "person" ? author.person : author && null;
}
