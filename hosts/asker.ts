// Whose message a Pi Roam agent works on: what it may read for that person depends on it.
import type { Context, PersonId } from "@earendil-works/pi-roam/v1";
import { inputAuthor } from "@earendil-works/pi-roam/v1/harness";
import type { ConversationId, EntryRecord } from "@earendil-works/pi-roam/v1/worker";

export type ConversationApi = { readonly conversationId: ConversationId; commit<T>(run: (tx: Scan) => Promise<T>, context: Context): Promise<T> };
type Scan = {
  scanEntries(query: { conversationId: ConversationId; maxEntryId?: EntryRecord["id"] }, limit: number): Promise<{ items: readonly EntryRecord[] }>;
};

/** The person whose message the agent works on; `null` when it works on none. */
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

/**
 * The person whose input is the newest in `entries` (newest first): `null` for an agent or a plugin, `undefined` without
 * an input. A subagent counts as an agent too, as anyone in the session can tell one what to say.
 */
export function askerIn(entries: readonly EntryRecord[]): PersonId | null | undefined {
  const author = entries.map(inputAuthor).find((found) => found !== undefined);
  return author?.kind === "person" ? author.person : author && null;
}
