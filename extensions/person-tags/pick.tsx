import { collect, type FacetSelf } from "@earendil-works/pi-roam/v1";
import { ChatBubbleIcon } from "@earendil-works/pi-roam/v1/web";
import { type MentionTypeEntry, type MentionTypePage, MentionTypes, type SourceProps } from "@earendil-works/pi-roam/v1/web/mentions";
import { useEffect } from "react";
import { useTags } from "./follow.ts";
import { type TaggedSession, TaggedSessionMention, taggedItems } from "./mention.ts";
import { messages } from "./messages.ts";
import styles from "./pick.module.css";

/** The sessions someone tagged you in, at the top of the composer's `@` list. */
export function taggedSessionPage(self: FacetSelf) {
  const page: MentionTypePage<TaggedSession> = {
    title: messages.message("sessions"),
    icon: TaggedIcon,
    source: Source,
    open: ({ session }) => ({ kind: "target", target: { kind: "workspace", workspace: session } }),
    describe: () => messages.message("session"),
  };
  // `mentionType` gives a plugin only a group below Pi's. Pi's first group is the one of people.
  collect(self, MentionTypes, [{ type: TaggedSessionMention, page, group: "people" } as unknown as MentionTypeEntry]);
}

const TaggedIcon = () => (
  <span className={styles.icon}>
    <ChatBubbleIcon />
  </span>
);

function Source({ query, base, purpose, where, report }: SourceProps<TaggedSession>) {
  const tags = useTags();
  useEffect(() => {
    const items = base && purpose === "insert" ? taggedItems(tags, query, where.session) : [];
    report({ query, items, done: true });
  }, [tags, query, base, purpose, where.session, report]);
  return null;
}
